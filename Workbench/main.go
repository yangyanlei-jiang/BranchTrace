// A single operation per process. The host chooses the working directory,
// passes JSON over stdin, and never takes an executable or a shell command
// from a web view. Git writes require trust. Codex runs separately outside the repository.
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"time"
)

type M = map[string]any

func str(p M, k string) string { s, _ := p[k].(string); return s }
func yes(p M, k string) bool   { v, _ := p[k].(bool); return v }
func digest(s string) string   { return fmt.Sprintf("%x", sha256.Sum256([]byte(s))) }

var ctx context.Context
var stale = errors.New("The repository changed. Refresh before continuing.")
var unavailable = errors.New("This action is not available for the current file or branch.")
var refHash = regexp.MustCompile("^[a-f0-9]{8,64}$")
var gitBin string

func main() {
	var cancel context.CancelFunc
	ctx, cancel = context.WithTimeout(context.Background(), 100*time.Second)
	defer cancel()
	var input struct {
		Op     string
		Params M
	}
	output := M{}
	if err := json.NewDecoder(io.LimitReader(os.Stdin, 16<<20)).Decode(&input); err != nil {
		output["error"] = "Invalid request."
	} else if len(os.Args) == 2 && os.Args[1] == "--codex" {
		data, err := codexRequest(input.Op, input.Params)
		if err != nil {
			output["error"] = err.Error()
		} else {
			output["data"] = data
		}
	} else if data, err := run(input.Op, input.Params); err != nil {
		output["error"] = err.Error()
	} else {
		output["data"] = data
	}
	json.NewEncoder(os.Stdout).Encode(output)
}
func run(op string, p M) (M, error) {
	if runtime.GOOS == "darwin" {
		gitBin = "/usr/bin/git"
	} else {
		b, err := exec.LookPath("git.exe")
		if err != nil || !filepath.IsAbs(b) {
			return nil, errors.New("Git for Windows is required.")
		}
		gitBin = b
	}
	root, e := git("rev-parse", "--show-toplevel")
	cwd, _ := os.Getwd()
	r, e1 := os.Stat(trim(root))
	d, e2 := os.Stat(cwd)
	if e != nil || e1 != nil || e2 != nil || !os.SameFile(r, d) {
		return nil, errors.New("The selected repository is unavailable.")
	}
	branch := optional("symbolic-ref", "--quiet", "--short", "HEAD")
	head := optional("rev-parse", "--verify", "HEAD")
	if branch == "" || str(p, "branch") != branch || (head != "" && !refHash.MatchString(str(p, "head"))) || !strings.HasPrefix(head, str(p, "head")) {
		return nil, stale
	}
	if strings.HasPrefix(op, "lab") {
		return gitlab(op, p, branch, head)
	}
	if op == "track" || op == "push" {
		return publish(op, p, branch, head)
	}
	if op == "diff" || op == "hunk" || op == "undo" {
		return blocks(op, p, head)
	}
	if op != "state" && op != "file" && op != "all" && op != "restore" && op != "commit" {
		return nil, unavailable
	}
	s, err := readState(branch, head)
	if err != nil {
		return nil, err
	}
	if op == "state" {
		return s.data(), nil
	}
	if str(p, "version") != s.version {
		return nil, stale
	}
	if op == "file" {
		switch str(p, "action") {
		case "discard", "remove", "ignore":
			return changeFile(s, str(p, "path"), str(p, "action"))
		}
	}
	if op == "restore" {
		path := str(p, "path")
		for _, f := range s.working {
			if f.Path == path && f.Status == "D" {
				if _, err := os.Lstat(path); !os.IsNotExist(err) {
					return nil, stale
				}
				_, err := git("restore", "--worktree", "--", path)
				return M{}, err
			}
		}
		return nil, unavailable
	}
	if op == "commit" {
		msg := strings.TrimSpace(str(p, "message"))
		if len(s.conflicts) != 0 || len(s.staged) == 0 || msg == "" || len(msg) > 65536 {
			return nil, unavailable
		}
		for _, key := range []string{"MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-apply", "rebase-merge", "sequencer"} {
			f := optional("rev-parse", "--git-path", key)
			if _, err := os.Stat(f); err == nil {
				return nil, errors.New("Finish the current merge, rebase or replay in Git before committing.")
			}
		}
		if _, err := call(msg+"\n", "commit", "-F", "-"); err != nil {
			return nil, err
		}
		return M{"hash": optional("rev-parse", "--short", "HEAD")}, nil
	}
	stage := str(p, "action") == "stage"
	if !stage && str(p, "action") != "unstage" {
		return nil, unavailable
	}
	items := s.working
	if !stage {
		items = s.staged
	}
	files := []string{}
	for _, entry := range items {
		if op == "file" && entry.Path != str(p, "path") {
			continue
		}
		files = append(files, entry.Path)
		if entry.Old != "" {
			files = append(files, entry.Old)
		}
	}
	if len(files) == 0 {
		return nil, unavailable
	}
	args := []string{"add", "-A"}
	if !stage {
		args = []string{"restore", "--staged"}
		if head == "" {
			args = []string{"rm", "--cached", "-q"}
		}
	}
	args = append(args, "--pathspec-from-file=-", "--pathspec-file-nul")
	_, err = call(strings.Join(files, "\x00")+"\x00", args...)
	return M{}, err
}
func trim(s string) string               { return strings.TrimSuffix(strings.TrimSuffix(s, "\n"), "\r") }
func optional(args ...string) string     { out, _ := git(args...); return trim(out) }
func git(args ...string) (string, error) { return call("", args...) }

type capped struct {
	bytes.Buffer
	limit int
}

func (b *capped) Write(p []byte) (int, error) {
	if b.Len()+len(p) > b.limit {
		return 0, errors.New("output limit")
	}
	return b.Buffer.Write(p)
}
func call(input string, args ...string) (string, error) {
	return gitCommand(input, "", args...)
}

func gitCommand(input, protocols string, args ...string) (string, error) {
	flags := []string{"--no-pager", "--no-optional-locks", "--literal-pathspecs", "-c", "color.ui=false", "-c", "diff.relative=false", "-c", "core.quotePath=true", "-c", "core.fsmonitor=false", "-c", "submodule.recurse=false"}
	cmd := exec.CommandContext(ctx, gitBin, append(flags, args...)...)
	hide(cmd)
	for _, kv := range os.Environ() {
		if !strings.HasPrefix(strings.ToUpper(kv), "GIT_") {
			cmd.Env = append(cmd.Env, kv)
		}
	}
	cmd.Env = append(cmd.Env, "LC_ALL=C", "GIT_TERMINAL_PROMPT=0", "GIT_NO_LAZY_FETCH=1", "GIT_ALLOW_PROTOCOL="+protocols)
	var out capped
	out.limit = 64 << 20
	var diag capped
	diag.limit = 128 << 10
	cmd.Stdout = &out
	cmd.Stderr = &diag
	cmd.Stdin = strings.NewReader(input)
	cmd.WaitDelay = 3 * time.Second
	err := cmd.Run()
	if err != nil {
		if ctx.Err() != nil {
			return "", errors.New("Git timed out. Check the repository before retrying.")
		}
		if !errors.As(err, new(*exec.ExitError)) {
			return "", errors.New("Git is unavailable or the requested output is too large.")
		}
		msg := strings.ToLower(diag.String())
		switch {
		case strings.Contains(msg, "identity unknown") || strings.Contains(msg, "auto-detect email"):
			return "", errors.New("Configure user.name and user.email in Git first.")
		case strings.Contains(msg, "non-fast-forward") || strings.Contains(msg, "fetch first"):
			return "", errors.New("The remote branch has new commits. Synchronize it before pushing.")
		case strings.Contains(msg, "index.lock"):
			return "", errors.New("Another Git process has locked the index.")
		case args[0] == "push":
			return "", pushError(msg)
		case args[0] == "commit":
			return "", errors.New("Commit failed. Check staged changes, signing, identity and Git hooks.")
		case args[0] == "apply":
			return "", errors.New("The patch no longer applies cleanly. Refresh and review the file.")
		}
		return "", fmt.Errorf("Git %s failed. Check repository status and permissions.", args[0])
	}
	return out.String(), nil
}

type item struct {
	Path   string `json:"path"`
	Old    string `json:"oldPath,omitempty"`
	Status string `json:"status"`
}
type status struct {
	branch, head, version string
	staged, working       []item
	conflicts             []string
}

var diffOpts = []string{"diff", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/", "--full-index", "--unified=3", "--ignore-submodules=dirty"}

func readState(branch, head string) (status, error) {
	s := status{branch: branch, head: head, staged: []item{}, working: []item{}, conflicts: []string{}}
	raw, err := git("status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignore-submodules=dirty", "--renames")
	if err != nil {
		return s, err
	}
	fields := strings.Split(raw, "\x00")
	for i := 0; i < len(fields)-1; i++ {
		v := fields[i]
		if len(v) < 4 {
			return s, unavailable
		}
		xy, path := v[:2], v[3:]
		old := ""
		if strings.ContainsAny(xy, "RC") {
			i++
			if i >= len(fields)-1 {
				return s, unavailable
			}
			old = fields[i]
		}
		if strings.Contains(xy, "U") || xy == "AA" || xy == "DD" {
			s.conflicts = append(s.conflicts, path)
			continue
		}
		if xy[0] != ' ' && xy[0] != '?' {
			s.staged = append(s.staged, item{path, old, xy[:1]})
		}
		if xy[1] != ' ' {
			s.working = append(s.working, item{path, "", xy[1:]})
		}
	}
	index, err := git("ls-files", "--stage", "-z")
	if err != nil {
		return s, err
	}
	hash := sha256.New()
	for _, v := range []string{branch, head, raw, index} {
		io.WriteString(hash, v+"\x00")
	}
	for _, file := range s.working {
		st, e := os.Lstat(file.Path)
		if os.IsNotExist(e) && file.Status == "D" {
			continue
		}
		if e != nil {
			return s, stale
		}
		fmt.Fprint(hash, st.Mode(), st.Size(), st.ModTime().UnixNano())
		if st.Mode().IsRegular() {
			f, e := os.Open(file.Path)
			if e != nil {
				return s, e
			}
			_, e = io.Copy(hash, f)
			f.Close()
			if e != nil {
				return s, e
			}
		}
	}
	s.version = fmt.Sprintf("%x", hash.Sum(nil))
	return s, nil
}
func (s status) data() M {
	m := remoteStatus(s.branch, s.head)
	m["branch"] = s.branch
	m["head"] = s.head
	m["working"] = s.working
	m["staged"] = s.staged
	m["conflicts"] = s.conflicts
	m["version"] = s.version
	return m
}
func safeFile(path string) bool {
	if !filepath.IsLocal(path) || path == "." || strings.ContainsRune(path, 0) || filepath.ToSlash(filepath.Clean(path)) != path {
		return false
	}
	for _, name := range strings.Split(path, "/") {
		if strings.EqualFold(name, ".git") {
			return false
		}
	}
	abs, e := filepath.Abs(path)
	if e != nil {
		return false
	}
	resolved, e := filepath.EvalSymlinks(abs)
	if e != nil || resolved != abs {
		return false
	}
	st, e := os.Lstat(abs)
	return e == nil && st.Mode().IsRegular()
}

func blocks(op string, p M, head string) (M, error) {
	path := str(p, "path")
	if !safeFile(path) {
		return nil, unavailable
	}
	if optional("ls-files", "-u", "--", path) != "" {
		return nil, unavailable
	}
	if op == "undo" {
		if optional("hash-object", "--no-filters", "--", path) != str(p, "after") {
			return nil, stale
		}
		patch := str(p, "patch")
		stats, e := call(patch, "apply", "--numstat", "-z")
		_, name, ok := strings.Cut(stats, "\t")
		_, name, ok2 := strings.Cut(name, "\t")
		if e != nil || !ok || !ok2 || name != path+"\x00" {
			return nil, unavailable
		}
		_, e = call(patch, "apply", "--whitespace=nowarn")
		return M{}, e
	}
	var list = []M{}
	var dirty bool
	for _, scope := range []string{"working", "staged", "committed"} {
		args := slices.Clone(diffOpts)
		if scope == "staged" {
			args = append(args, "--cached")
		}
		if scope == "committed" {
			base := str(p, "base")
			if head == "" || !refHash.MatchString(base) || strings.HasPrefix(head, base) {
				continue
			}
			args = append(args, base, head)
		}
		raw, e := git(append(args, "--", path)...)
		if e != nil {
			return nil, e
		}
		if raw == "" {
			continue
		}
		if scope != "committed" {
			dirty = true
		}
		if len(raw) > 4<<20 || strings.Contains(raw, "\ndiff --git ") {
			continue
		}
		pos := strings.Index(raw, "\n@@ ")
		if pos < 0 {
			continue
		}
		header := raw[:pos+1]
		if strings.Contains(header, "/dev/null") || strings.Contains(header, " mode ") || !strings.Contains(header, " 100") {
			continue
		}
		actions := []string{}
		switch scope {
		case "working":
			actions = []string{"stage", "discard"}
		case "staged":
			actions = []string{"unstage"}
		case "committed":
			if !dirty {
				actions = []string{"reverse"}
			}
		}
		sig := digest(head + "\x00" + scope + "\x00" + raw)
		for n, piece := range strings.Split(strings.TrimSuffix(raw[pos+1:], "\n"), "\n@@ ") {
			if n > 0 {
				piece = "@@ " + piece
			}
			piece += "\n"
			id := sig + fmt.Sprint(n)
			list = append(list, M{"scope": scope, "id": id, "patch": piece, "actions": actions})
			if op != "hunk" || id != str(p, "id") {
				continue
			}
			act := str(p, "action")
			if !slices.Contains(actions, act) {
				return nil, unavailable
			}
			flags := []string{"apply", "--whitespace=nowarn"}
			if act != "stage" {
				flags = append(flags, "--reverse")
			}
			if act == "stage" || act == "unstage" {
				flags = append(flags, "--cached")
			}
			patch := header + piece
			if _, err := call(patch, flags...); err != nil {
				return nil, err
			}
			result := M{}
			if act == "discard" || act == "reverse" {
				if after := optional("hash-object", "--no-filters", "--", path); after != "" {
					result["undo"] = M{"path": path, "patch": patch, "after": after}
				}
			}
			return result, nil
		}
	}
	if op != "diff" {
		return nil, stale
	}
	return M{"blocks": list}, nil
}
