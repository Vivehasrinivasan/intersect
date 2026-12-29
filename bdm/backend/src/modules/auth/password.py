from getpass import getpass
from hashlib import scrypt
from secrets import token_hex, compare_digest


def encode(password: str, salt: str) -> str:
    key = scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**15, r=8, p=1, maxmem=67108864)
    return salt + "." + key.hex()


def matches(password: str, stored: str) -> bool:
    salt = stored.partition(".")[0] or token_hex(16)
    return compare_digest(encode(password, salt), stored)


if __name__ == "__main__":
    value = getpass("New password: ")
    if len(value) < 12:
        raise SystemExit("Use at least 12 characters")
    print(encode(value, token_hex(16)))
