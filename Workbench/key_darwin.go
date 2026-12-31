package main

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework Foundation -framework Security
#import <Foundation/Foundation.h>
#import <Security/Security.h>

static OSStatus keychain(char *buffer, int *length, int operation) {
    @autoreleasepool {
        NSMutableDictionary *query = [NSMutableDictionary dictionaryWithDictionary:@{
            (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
            (__bridge id)kSecAttrService: @"io.github.yangyanlei-jiang.BranchTrace.OpenAI",
            (__bridge id)kSecAttrAccount: @"OpenAI API Key"
        }];
        if (operation == 2) {
            OSStatus status = SecItemDelete((__bridge CFDictionaryRef)query);
            return status == errSecItemNotFound ? errSecSuccess : status;
        }
        if (operation == 1) {
            NSData *data = [NSData dataWithBytes:buffer length:*length];
            NSDictionary *value = @{(__bridge id)kSecValueData: data};
            OSStatus status = SecItemUpdate((__bridge CFDictionaryRef)query, (__bridge CFDictionaryRef)value);
            if (status != errSecItemNotFound) return status;
            [query addEntriesFromDictionary:value];
            return SecItemAdd((__bridge CFDictionaryRef)query, NULL);
        }
        query[(__bridge id)kSecReturnData] = @YES;
        CFTypeRef result = NULL;
        OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &result);
        if (status != errSecSuccess) return status;
        NSData *data = (__bridge NSData *)result;
        if (data.length > *length) status = errSecParam;
        else {
            *length = (int)data.length;
            [data getBytes:buffer length:*length];
        }
        CFRelease(result);
        return status;
    }
}
*/
import "C"

import "unsafe"

func readKey() (string, error) {
	buf := make([]byte, maxKeySize)
	n := C.int(len(buf))
	if C.keychain((*C.char)(unsafe.Pointer(&buf[0])), &n, 0) != 0 {
		return "", errVault
	}
	return string(buf[:n]), nil
}

func writeKey(key string) error {
	if key == "" {
		if C.keychain(nil, nil, 2) != 0 {
			return errVault
		}
		return nil
	}
	buf := []byte(key)
	n := C.int(len(buf))
	if C.keychain((*C.char)(unsafe.Pointer(&buf[0])), &n, 1) != 0 {
		return errVault
	}
	return nil
}
