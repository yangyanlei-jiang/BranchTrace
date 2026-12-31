package main

import (
	"os"
	"path/filepath"
	"syscall"
	"unsafe"
)

// CREDENTIALW, CRED_TYPE_GENERIC, scoped to the current Windows user.
type credential struct {
	flags, kind     uint32
	target, comment *uint16
	written         syscall.Filetime
	size            uint32
	blob            *byte
	persist, count  uint32
	attributes      uintptr
	alias, user     *uint16
}

var vault = syscall.NewLazyDLL(filepath.Join(os.Getenv("SystemRoot"), "System32", "advapi32.dll"))
var target, _ = syscall.UTF16PtrFromString("BranchTrace/OpenAI")

func readKey() (string, error) {
	var item *credential
	ok, _, _ := vault.NewProc("CredReadW").Call(uintptr(unsafe.Pointer(target)), 1, 0, uintptr(unsafe.Pointer(&item)))
	if ok == 0 {
		return "", errVault
	}
	defer vault.NewProc("CredFree").Call(uintptr(unsafe.Pointer(item)))
	if item.size > maxKeySize || item.blob == nil {
		return "", errVault
	}
	return string(unsafe.Slice(item.blob, item.size)), nil
}

func writeKey(key string) error {
	if key == "" {
		ok, _, e := vault.NewProc("CredDeleteW").Call(uintptr(unsafe.Pointer(target)), 1, 0)
		if ok == 0 && e != syscall.Errno(1168) {
			return errVault
		}
		return nil
	}
	data := []byte(key)
	item := credential{kind: 1, target: target, size: uint32(len(data)), blob: &data[0], persist: 2}
	ok, _, _ := vault.NewProc("CredWriteW").Call(uintptr(unsafe.Pointer(&item)), 0)
	if ok == 0 {
		return errVault
	}
	return nil
}
