import ctypes
import errno
import os
import socket
import sys

seccomp = ctypes.CDLL("libseccomp.so.2")
seccomp.seccomp_init.argtypes = [ctypes.c_uint32]
seccomp.seccomp_init.restype = ctypes.c_void_p
seccomp.seccomp_rule_add.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_uint]
seccomp.seccomp_syscall_resolve_name.argtypes = [ctypes.c_char_p]
seccomp.seccomp_load.argtypes = [ctypes.c_void_p]
ctx = seccomp.seccomp_init(0x7fff0000)
assert ctx
for name in (b"socket", b"socketpair", b"connect", b"io_uring_setup"):
    ident = seccomp.seccomp_syscall_resolve_name(name)
    assert ident >= 0 and seccomp.seccomp_rule_add(ctx, 0x50000 | errno.EPERM, ident, 0) == 0
assert seccomp.seccomp_load(ctx) == 0
try:
    socket.socket()
except PermissionError:
    print("Network socket blocked in inference process.", file=sys.stderr, flush=True)
else:
    raise SystemExit("Network isolation failed")
os.closerange(3, 65536)
os.execv(sys.argv[1], sys.argv[1:])
