package main

import (
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

var scp = regexp.MustCompile("^(?:[^@/:]+@)?([^/:]+):(.+)$")

func remoteInfo(raw string) (string, string) {
	var host, path string
	if strings.Contains(raw, "://") {
		u, e := url.Parse(raw)
		if e != nil {
			return "", ""
		}
		host = u.Host
		if u.Scheme == "ssh" {
			host = u.Hostname()
		}
		path = u.Path
	} else if parts := scp.FindStringSubmatch(raw); parts != nil {
		host = parts[1]
		path = parts[2]
	}
	return host, strings.TrimSuffix(strings.Trim(path, "/"), ".git")
}
func remoteStatus(branch, head string) M {
	upstream := optional("for-each-ref", "--format=%(upstream:short)", "refs/heads/"+branch)
	remotes := []M{}
	version := branch + "\x00" + head + "\x00" + upstream
	selected := ""
	for _, name := range strings.Split(optional("remote"), "\n") {
		if name == "" || strings.HasPrefix(name, "-") {
			continue
		}
		raw := optional("remote", "get-url", "--push", "--all", name)
		if raw == "" || strings.ContainsAny(raw, "\r\n") || optional("config", "--bool", "--get", "remote."+name+".mirror") == "true" {
			continue
		}
		host, project := remoteInfo(raw)
		remotes = append(remotes, M{"name": name, "host": host, "project": project})
		version += "\x00" + name + "\x00" + raw
		if selected == "" || name == "origin" {
			selected = name
		}
	}
	for _, r := range remotes {
		if strings.HasPrefix(upstream, str(r, "name")+"/") {
			selected = str(r, "name")
		}
	}
	ahead, behind := 0, 0
	commits := []M{}
	if head != "" {
		rev := "HEAD"
		if upstream != "" && optional("rev-parse", "--verify", "@{u}") != "" {
			rev = "@{u}..HEAD"
			behind, _ = strconv.Atoi(optional("rev-list", "--count", "HEAD..@{u}"))
		}
		ahead, _ = strconv.Atoi(optional("rev-list", "--count", rev))
		for _, row := range strings.Split(optional("log", "-20", "--format=%h %s", rev), "\n") {
			if hash, subject, ok := strings.Cut(row, " "); ok {
				commits = append(commits, M{"hash": hash, "subject": subject})
			}
		}
	}
	return M{"remote": selected, "remotes": remotes, "upstream": upstream, "ahead": ahead, "behind": behind, "commits": commits, "pushVersion": digest(version)}
}
func publish(op string, p M, branch, head string) (M, error) {
	s := remoteStatus(branch, head)
	if str(p, "pushVersion") != s["pushVersion"] || head == "" {
		return nil, stale
	}
	remote, dest := str(p, "remote"), str(p, "dest")
	if op == "track" && dest == "" {
		_, e := git("branch", "--unset-upstream")
		return M{}, e
	}
	found := false
	for _, r := range s["remotes"].([]M) {
		if remote == r["name"] {
			found = true
		}
	}
	if !found || dest == "" || strings.HasPrefix(dest, "-") {
		return nil, unavailable
	}
	if _, e := git("check-ref-format", "refs/heads/"+dest); e != nil {
		return nil, errors.New("Invalid destination branch.")
	}
	if op == "track" {
		_, e := git("branch", "--set-upstream-to=refs/remotes/"+remote+"/"+dest, branch)
		return M{}, e
	}
	// Exactly one explicit, non-force refspec. Pin the reviewed commit.
	ref := "refs/heads/" + dest
	if _, e := git("push", "--no-follow-tags", "--", remote, head+":"+ref); e != nil {
		return nil, e
	}
	if yes(p, "track") {
		if _, e := git("branch", "--set-upstream-to=refs/remotes/"+remote+"/"+dest, branch); e != nil {
			return M{"warning": fmt.Sprintf("Pushed to %s. Set the upstream manually.", remote)}, nil
		}
	}
	return M{}, nil
}
