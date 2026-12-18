// Commit a checked private directory without replacing even an empty target.
#define _GNU_SOURCE
#include <sys/stat.h>
#include <fcntl.h>
#include <errno.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static int component(const char *name) {
    return *name && !strchr(name, '/') && strcmp(name, ".") && strcmp(name, "..");
}

static int matches(struct stat *s, char *dev, char *ino) {
    return S_ISDIR(s->st_mode) && (uintmax_t)s->st_dev == strtoumax(dev, NULL, 10)
        && (uintmax_t)s->st_ino == strtoumax(ino, NULL, 10);
}

int main(int argc, char **argv) {
    if (argc != 8 || !component(argv[2]) || !component(argv[3])
        || strncmp(argv[2], ".vboxkit-", 9)) return 2;
    int dir = open(argv[1], O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
    struct stat s;
    if (dir < 0 || fstat(dir, &s) || !matches(&s, argv[4], argv[5])
        || fstatat(dir, argv[2], &s, AT_SYMLINK_NOFOLLOW)
        || !matches(&s, argv[6], argv[7])) return 2;
#if defined(__APPLE__)
    int status = renameatx_np(dir, argv[2], dir, argv[3], RENAME_EXCL);
#elif defined(__linux__)
    int status = renameat2(dir, argv[2], dir, argv[3], RENAME_NOREPLACE);
#else
    return 3;
#endif
    if (status == 0) {
        (void)fsync(dir);
        return 0;
    }
    if (errno == EEXIST || errno == ENOTEMPTY) return 1;
    if (errno == ENOTSUP || errno == ENOSYS || errno == EINVAL || errno == EXDEV) return 3;
    return 4;
}
