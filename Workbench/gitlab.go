package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// No automatic network requests. The selected HTTPS origin must not redirect
// a PRIVATE-TOKEN header, including to another GitLab instance.
type gitlabClient struct{ origin, token, project string }

func (c gitlabClient) request(method, path string, body M, out any) error {
	data := []byte{}
	if body != nil {
		data, _ = json.Marshal(body)
	}
	req, e := http.NewRequestWithContext(ctx, method, c.origin+"/api/v4/"+path, bytes.NewReader(data))
	if e != nil {
		return unavailable
	}
	req.Header.Set("PRIVATE-TOKEN", c.token)
	req.Header.Set("Content-Type", "application/json")
	client := http.Client{Timeout: 18 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, e := client.Do(req)
	if e != nil {
		return errors.New("GitLab connection failed. Verify the HTTPS host and network.")
	}
	defer res.Body.Close()
	if res.StatusCode/100 != 2 {
		return fmt.Errorf("GitLab HTTP %d. Check project, permissions, branch and merge status.", res.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(res.Body, 8<<20)).Decode(out)
}
func num(m M, key string) int  { n, _ := m[key].(float64); return int(n) }
func object(m M, key string) M { v, _ := m[key].(M); return v }
func gitlab(op string, p M, branch, head string) (M, error) {
	u, e := url.Parse(str(p, "host"))
	if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || strings.Trim(u.Path, "/") != "" {
		return nil, errors.New("Use the GitLab HTTPS origin, without a path.")
	}
	project := strings.Trim(str(p, "project"), "/")
	c := gitlabClient{"https://" + u.Host, str(p, "token"), "projects/" + url.PathEscape(project)}
	if !strings.Contains(project, "/") || c.token == "" {
		return nil, errors.New("Specify namespace/project and an API token.")
	}
	var meta M
	if e = c.request("GET", c.project, nil, &meta); e != nil {
		return nil, e
	}
	target := str(p, "target")
	if target == "" {
		target = str(meta, "default_branch")
	}
	base := c.project + "/merge_requests"
	result := M{"target": target, "project": str(meta, "path_with_namespace")}
	var mr M
	if op == "labCreate" {
		body := M{"source_branch": branch, "target_branch": target, "title": str(p, "title"), "description": str(p, "description")}
		if reviewer := strings.TrimPrefix(strings.TrimSpace(str(p, "reviewer")), "@"); reviewer != "" {
			var users []M
			if e = c.request("GET", "users?username="+url.QueryEscape(reviewer), nil, &users); e != nil {
				return nil, e
			}
			if len(users) != 1 || !strings.EqualFold(str(users[0], "username"), reviewer) {
				return nil, errors.New("GitLab reviewer not found.")
			}
			body["reviewer_ids"] = []int{num(users[0], "id")}
		}
		if e = c.request("POST", base, body, &mr); e != nil {
			return nil, e
		}
	} else if id := num(p, "iid"); id > 0 {
		if e = c.request("GET", base+"/"+strconv.Itoa(id), nil, &mr); e != nil {
			return nil, e
		}
	} else {
		if op != "labRead" {
			return nil, unavailable
		}
		var list []M
		q := url.Values{"source_branch": {branch}, "target_branch": {target}, "state": {"opened"}, "scope": {"all"}}
		if e = c.request("GET", base+"?"+q.Encode(), nil, &list); e != nil {
			return nil, e
		}
		for _, m := range list {
			if num(m, "source_project_id") == num(meta, "id") {
				mr = m
				break
			}
		}
		if mr == nil {
			return result, nil
		}
		if e = c.request("GET", base+"/"+strconv.Itoa(num(mr, "iid")), nil, &mr); e != nil {
			return nil, e
		}
	}
	if str(mr, "source_branch") != branch || num(mr, "source_project_id") != num(meta, "id") || str(mr, "target_branch") != target {
		return nil, stale
	}
	path := base + "/" + strconv.Itoa(num(mr, "iid"))
	pipeline := object(mr, "head_pipeline")
	ci := str(pipeline, "status")
	var approval M
	approved := -1
	if op != "labComment" && c.request("GET", path+"/approvals", nil, &approval) == nil {
		approved = num(approval, "approvals_left")
	}
	sha := str(mr, "sha")
	ready := sha != "" && sha == head && str(mr, "state") == "opened" && str(mr, "detailed_merge_status") == "mergeable" && !yes(mr, "draft") && !yes(mr, "has_conflicts") && approved <= 0 && (ci == "" || ci == "success" || ci == "skipped")
	switch op {
	case "labRead", "labCreate":
	case "labComment":
		var note M
		if e = c.request("POST", path+"/notes", M{"body": str(p, "body")}, &note); e != nil {
			return nil, e
		}
	case "labRetry":
		if ci != "failed" || num(pipeline, "id") != num(p, "pipelineID") || num(pipeline, "project_id") != num(meta, "id") || sha != str(p, "sha") {
			return nil, stale
		}
		var next M
		if e = c.request("POST", c.project+"/pipelines/"+strconv.Itoa(num(pipeline, "id"))+"/retry", M{}, &next); e != nil {
			return nil, e
		}
		ci = str(next, "status")
	case "labMerge":
		if !ready || str(p, "sha") != sha {
			return nil, stale
		}
		var merged M
		if e = c.request("PUT", path+"/merge", M{"sha": sha, "squash": yes(p, "squash"), "should_remove_source_branch": false}, &merged); e != nil {
			return nil, e
		}
		mr = merged
		ready = false
	default:
		return nil, unavailable
	}
	result["mr"] = M{"id": num(mr, "iid"), "title": str(mr, "title"), "sha": sha, "state": str(mr, "state"), "ci": ci, "pipelineID": num(pipeline, "id"), "approvals": approved, "status": str(mr, "detailed_merge_status"), "conflict": yes(mr, "has_conflicts"), "ready": ready, "synced": sha == head}
	return result, nil
}
