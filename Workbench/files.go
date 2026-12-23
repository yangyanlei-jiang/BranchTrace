package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
)

// Called only after checking the head, index and working tree version.
func changeFile(s status, path, action string) (M, error) {
	if !safeFile(path) {
		return nil, unavailable
	}
	statusOf := func(items []item) string {
		for _, file := range items {
			if file.Path == path {
				return file.Status
			}
		}
		return ""
	}
	work, staged := statusOf(s.working), statusOf(s.staged)
	switch {
	case action == "discard" && work == "M":
		_, err := git("restore", "--worktree", "--", path)
		return M{}, err
	case action == "remove" && work == "M" && staged == "":
		// Stop tracking without deleting the user's working copy. Never force.
		_, err := git("rm", "--cached", "--", path)
		return M{}, err
	case action == "ignore" && work == "?" && staged == "":
		return M{}, excludeLocal(path)
	}
	return nil, unavailable
}

// Append one literal, root-anchored rule to this repository's local excludes.
// Refuse links and special files, including in a linked worktree's common dir.
func excludeLocal(path string) error {
	if strings.ContainsAny(path, "\r\n") {
		return unavailable
	}
	dir, err := git("rev-parse", "--git-common-dir")
	if err != nil {
		return err
	}
	base, err := filepath.Abs(trim(dir))
	if err != nil {
		return err
	}
	if actual, err := filepath.EvalSymlinks(base); err != nil || actual != base {
		return unavailable
	}
	info := filepath.Join(base, "info")
	if err := os.Mkdir(info, 0755); err != nil && !os.IsExist(err) {
		return err
	}
	if st, err := os.Lstat(info); err != nil || !st.IsDir() {
		return unavailable
	}
	name := filepath.Join(info, "exclude")
	st, err := os.Lstat(name)
	flags := os.O_APPEND | os.O_WRONLY
	if os.IsNotExist(err) {
		flags |= os.O_CREATE | os.O_EXCL
	} else if err != nil || !st.Mode().IsRegular() {
		return unavailable
	}
	f, err := os.OpenFile(name, flags, 0644)
	if err != nil {
		return err
	}
	defer f.Close()
	opened, err := f.Stat()
	if err != nil || !opened.Mode().IsRegular() || (st != nil && !os.SameFile(st, opened)) {
		return stale
	}
	escape := strings.NewReplacer("\\", "\\\\", "*", "\\*", "?", "\\?", "[", "\\[", "]", "\\]", " ", "\\ ")
	if _, err := f.WriteString("\n/" + escape.Replace(path) + "\n"); err != nil {
		return err
	}
	if ignored, err := git("ls-files", "--others", "--ignored", "--exclude-standard", "-z", "--", path); err != nil || ignored != path+"\x00" {
		return errors.New("Local rule saved, but another Git rule still includes this file.")
	}
	return nil
}
