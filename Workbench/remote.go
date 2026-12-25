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
		// Never pass the raw URL (which may contain credentials) to the UI.
		httpRemote := strings.HasPrefix(strings.ToLower(raw), "http://")
		remotes = append(remotes, M{"name": name, "host": host, "project": project, "http": httpRemote})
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
	found, httpRemote := false, false
	for _, r := range s["remotes"].([]M) {
		if remote == r["name"] {
			found = true
			httpRemote = yes(r, "http")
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
	protocols := "https:ssh:file"
	if httpRemote {
		if !yes(p, "allowHttp") {
			return nil, errors.New("Confirm HTTP for this push first.")
		}
		// Limit the exception to this reviewed push. Never allow HTTPS downgrades.
		protocols = "http:https"
	}
	if _, e := gitCommand("", protocols, "push", "--no-follow-tags", "--", remote, head+":"+ref); e != nil {
		return nil, e
	}
	if yes(p, "track") {
		if _, e := git("branch", "--set-upstream-to=refs/remotes/"+remote+"/"+dest, branch); e != nil {
			return M{"warning": fmt.Sprintf("Pushed to %s. Set the upstream manually.", remote)}, nil
		}
	}
	return M{}, nil
}

// Return fixed messages only. Git and credential helpers may print credentials,
// server responses or private repository URLs to stderr.
func pushError(message string) error {
	contains := func(parts ...string) bool {
		for _, part := range parts {
			if strings.Contains(message, part) {
				return true
			}
		}
		return false
	}
	switch {
	case contains("protected branch", "protected ref"):
		return errors.New("Protected branch. Push to a feature branch and open a merge request.")
	case contains("authentication failed", "terminal prompts disabled", "permission denied (publickey", "could not read username", "returned error: 401", "http basic: access denied"):
		return errors.New("Git authentication failed. Check your saved credentials or SSH key.")
	case contains("not allowed to push", "write access", "returned error: 403", "permission denied"):
		return errors.New("Push access denied. Check your project and branch permissions.")
	case contains("certificate", "host key verification failed", "ssl connect error"):
		return errors.New("Server verification failed. Check the certificate or SSH host key.")
	case contains("could not resolve", "couldn't connect", "failed to connect", "connection refused", "timed out", "network is unreachable"):
		return errors.New("Cannot reach the Git server. Check the remote address, network and VPN.")
	case contains("repository not found", "returned error: 404", "does not appear to be a git repository"):
		return errors.New("Repository unavailable. Check the remote path and read access.")
	case contains("transport '", "unsupported protocol"):
		return errors.New("Unsupported Git transport. Use HTTPS or SSH.")
	case contains("hook declined", "remote rejected"):
		return errors.New("The remote rejected this push. Check the server's hook and branch rules.")
	default:
		return errors.New("Push failed. Check Git credentials, branch permissions, hooks and remote updates.")
	}
}
