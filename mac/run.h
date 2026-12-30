// Starting, watching and stopping the server. Plain C, so it can be tested without a Mac.
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

static pid_t server = 0;
static int feed = -1;                                    // when this closes, the server stops

static int runs(const char *tool, char *const args[]) {  // runs a tool and waits for it: 0 is success
  pid_t p = fork(); if (p == 0) { execv(tool, args); _exit(127); }
  int s = 1; if (p < 0) return 1; while (waitpid(p, &s, 0) < 0 && errno == EINTR) {} return s;
}
static long version_of(const char *folder) {             // 0.8.0 becomes 8000, and nothing there becomes -1
  char path[2048], text[4096]; snprintf(path, sizeof path, "%s/package.json", folder);
  FILE *f = fopen(path, "r"); if (!f) return -1;
  size_t n = fread(text, 1, sizeof text - 1, f); fclose(f); text[n] = 0;
  int a, b, c; char *v = strstr(text, "\"version\"");
  return v && sscanf(v, "\"version\" : \"%d.%d.%d\"", &a, &b, &c) == 3 ? a * 1000000L + b * 1000L + c : -1;
}
// It runs from a copy, so that Check for updates can replace it without touching the app itself.
static const char *start_server(const char *resources, const char *home, const char *log) {
  char bundled[2048], code[2048], fresh[2048], old[2048], script[2048], path[4096];
  snprintf(bundled, sizeof bundled, "%s/server", resources); snprintf(code, sizeof code, "%s/server", home);
  snprintf(fresh, sizeof fresh, "%s/server.fresh", home); snprintf(old, sizeof old, "%s/server.old", home); snprintf(script, sizeof script, "%s/start.sh", code);
  mkdir(home, 0755);
  if (version_of(code) < version_of(bundled)) {
    char *rm[] = {"rm", "-rf", fresh, old, NULL}, *cp[] = {"cp", "-RX", bundled, fresh, NULL};
#ifndef __APPLE__
    cp[1] = "-R";
#endif
    runs("/bin/rm", rm); if (runs("/bin/cp", cp)) return "There may not be enough space on this Mac.";
    rename(code, old); if (rename(fresh, code)) { rename(old, code); return "The server could not be put in place."; }
    runs("/bin/rm", rm);
  }
  int in[2]; if (pipe(in)) return "The Mac is out of resources. Restart it and try again.";
  fcntl(in[1], F_SETFD, FD_CLOEXEC);
  int out = open(log, O_WRONLY | O_CREAT | O_TRUNC, 0644); if (out < 0) out = open("/dev/null", O_WRONLY);
  snprintf(path, sizeof path, "%s/runtime/bin:/usr/bin:/bin:/usr/sbin:/sbin", resources);
  setenv("PATH", path, 1); setenv("RABBIT_EARS_APP", "1", 1); setenv("NO_OPEN", "1", 1);   // the control room is in the app, not the browser
  server = fork();
  if (server == 0) { setpgid(0, 0); chdir(home); dup2(in[0], 0); dup2(out, 1); dup2(out, 2); close(in[0]); if (out > 2) close(out); char *a[] = {"bash", script, NULL}; execv("/bin/bash", a); _exit(127); }
  close(in[0]); close(out); if (server < 0) { server = 0; close(in[1]); return "The Mac is out of resources. Restart it and try again."; }
  feed = in[1]; return NULL;
}
static int alive(void) { int s; if (server && waitpid(server, &s, WNOHANG) != 0) server = 0; return server != 0; }
static void stop_server(void) {
  if (feed >= 0) { close(feed); feed = -1; }
  for (int i = 0; i < 50 && alive(); i++) usleep(100000);
  if (alive()) { pid_t p = server; kill(-p, SIGTERM); for (int i = 0; i < 20 && alive(); i++) usleep(100000); if (alive()) kill(-p, SIGKILL); }
}
