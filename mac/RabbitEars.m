// The Mac app: a small window around the server. Opening it starts the server, quitting it stops the server.
#if __has_include(<Cocoa/Cocoa.h>) && !defined(NO_COCOA)
#import <Cocoa/Cocoa.h>
#else
#import "cocoa-lite.h"
#endif
#include "run.h"

static NSString *const Control = @"http://localhost:8081";

@interface App : NSObject { NSWindow *window; NSTextField *title, *detail; NSButton *open, *copy; NSString *address, *home, *log; BOOL seen, quitting, started, busy; }
@end

@implementation App
- (NSTextField *)words:(NSRect)r size:(CGFloat)s bold:(BOOL)b {
  NSTextField *t = [[NSTextField alloc] initWithFrame:r]; [t setBezeled:NO]; [t setDrawsBackground:NO]; [t setEditable:NO]; [t setSelectable:!b];
  [t setFont:b ? [NSFont boldSystemFontOfSize:s] : [NSFont systemFontOfSize:s]]; if (!b) [t setTextColor:[NSColor secondaryLabelColor]];
  [[window contentView] addSubview:t]; return t;
}
- (NSButton *)button:(NSString *)name at:(NSRect)r does:(SEL)what {
  NSButton *b = [[NSButton alloc] initWithFrame:r]; [b setTitle:name]; [b setBezelStyle:1]; [b setTarget:self]; [b setAction:what]; [b setEnabled:NO];
  [[window contentView] addSubview:b]; return b;
}
- (void)say:(NSString *)a then:(NSString *)b { [title setStringValue:a]; [detail setStringValue:b]; }

- (void)build {
  window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 460, 200) styleMask:7 backing:2 defer:NO];   // title, close, minimise
  [window setTitle:@"Rabbit Ears"]; [window setReleasedWhenClosed:NO]; [window center];
  NSImageView *icon = [[NSImageView alloc] initWithFrame:NSMakeRect(24, 92, 84, 84)]; [icon setImage:[NSApp applicationIconImage]]; [[window contentView] addSubview:icon];
  title = [self words:NSMakeRect(124, 146, 316, 28) size:20 bold:YES]; detail = [self words:NSMakeRect(124, 74, 316, 68) size:13 bold:NO];
  open = [self button:@"Open control room" at:NSMakeRect(18, 20, 170, 32) does:@selector(openControl:)]; [open setKeyEquivalent:@"\r"];
  copy = [self button:@"Copy watch address" at:NSMakeRect(190, 20, 170, 32) does:@selector(copyAddress:)];
  [self say:@"Starting" then:@"The first time can take a moment."];
}
- (void)menu {
  NSMenu *bar = [[NSMenu alloc] initWithTitle:@""], *am = [[NSMenu alloc] initWithTitle:@"Rabbit Ears"], *em = [[NSMenu alloc] initWithTitle:@"Edit"], *wm = [[NSMenu alloc] initWithTitle:@"Window"];
  [[bar addItemWithTitle:@"" action:NULL keyEquivalent:@""] setSubmenu:am]; [[bar addItemWithTitle:@"Edit" action:NULL keyEquivalent:@""] setSubmenu:em]; [[bar addItemWithTitle:@"Window" action:NULL keyEquivalent:@""] setSubmenu:wm];
  [am addItemWithTitle:@"About Rabbit Ears" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
  [am addItemWithTitle:@"Hide Rabbit Ears" action:@selector(hide:) keyEquivalent:@"h"]; [am addItemWithTitle:@"Quit Rabbit Ears" action:@selector(terminate:) keyEquivalent:@"q"];
  [em addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@"c"];
  [wm addItemWithTitle:@"Close" action:@selector(performClose:) keyEquivalent:@"w"]; [[wm addItemWithTitle:@"Open control room" action:@selector(openControl:) keyEquivalent:@"o"] setTarget:self];
  [NSApp setMainMenu:bar];
}

- (void)applicationDidFinishLaunching:(id)n {
  signal(SIGPIPE, SIG_IGN); [self menu]; [self build]; [window makeKeyAndOrderFront:nil]; [NSApp activateIgnoringOtherApps:YES];
  if ([[[NSBundle mainBundle] bundlePath] hasPrefix:@"/Volumes/"]) {
    NSAlert *a = [[NSAlert alloc] init]; [a setMessageText:@"Move Rabbit Ears to Applications first"]; [a setInformativeText:@"Drag it onto the Applications folder, then open it from there."]; [a runModal];
    [NSApp terminate:nil]; return;
  }
  home = [[NSHomeDirectory() stringByAppendingPathComponent:@"Library/Application Support/Rabbit Ears App"] retain]; log = [[NSHomeDirectory() stringByAppendingPathComponent:@"Library/Logs/Rabbit Ears.log"] retain];
  [self tick:nil]; [NSTimer scheduledTimerWithTimeInterval:1.5 target:self selector:@selector(tick:) userInfo:nil repeats:YES];
}
- (void)tick:(id)t { if (busy || quitting) return; busy = YES; [self performSelectorInBackground:@selector(look) withObject:nil]; }
- (void)look {
  @autoreleasepool {
    NSData *d = [NSData dataWithContentsOfURL:[NSURL URLWithString:[Control stringByAppendingString:@"/api/state"]] options:2 error:NULL];   // 2: never from a cache
    id j = d ? [NSJSONSerialization JSONObjectWithData:d options:0 error:NULL] : nil;
    [self performSelectorOnMainThread:@selector(show:) withObject:[j isKindOfClass:[NSDictionary class]] ? j : nil waitUntilDone:YES];
  }
}
- (void)show:(NSDictionary *)j {
  busy = NO; if (quitting) return;
  NSString *a = [j valueForKeyPath:@"server.address"]; NSArray *tabs = [j objectForKey:@"tabs"];
  if ([a isKindOfClass:[NSString class]] && [tabs isKindOfClass:[NSArray class]]) {
    int on = 0; for (NSUInteger i = 0; i < [tabs count]; i++) if (![[[tabs objectAtIndex:i] objectForKey:@"status"] isEqual:@"off"]) on++;
    seen = YES; started = YES; [address release]; address = [a retain]; [open setEnabled:YES]; [copy setEnabled:YES];
    [self say:on == 0 ? @"Ready" : on == 1 ? @"1 channel on air" : [NSString stringWithFormat:@"%d channels on air", on] then:[@"Watch on any device on your Wi-Fi:\n" stringByAppendingString:a]];
  } else if (!started) {                                 // nothing is running yet, not even a copy started from Terminal
    started = YES; const char *bad = start_server([[[NSBundle mainBundle] resourcePath] fileSystemRepresentation], [home fileSystemRepresentation], [log fileSystemRepresentation]);
    if (bad) [self say:@"Rabbit Ears could not start" then:[NSString stringWithUTF8String:bad]];
  } else if (server && !alive()) {
    NSString *text = [NSString stringWithContentsOfFile:log encoding:4 error:NULL]; NSUInteger n = [text length];
    [open setEnabled:NO]; [copy setEnabled:NO]; [self say:@"The server stopped" then:n ? [text substringFromIndex:n > 160 ? n - 160 : 0] : @"Quit Rabbit Ears and open it again."];
  } else if (server && seen) [self say:@"Restarting" then:@"This takes a few seconds."];
}

- (void)openControl:(id)s { [[NSWorkspace sharedWorkspace] openURL:[NSURL URLWithString:Control]]; }
- (void)copyAddress:(id)s { if (!address) return; NSPasteboard *p = [NSPasteboard generalPasteboard]; [p clearContents]; [p setString:address forType:@"public.utf8-plain-text"]; [copy setTitle:@"Copied"]; [self performSelector:@selector(uncopy) withObject:nil afterDelay:1.5]; }
- (void)uncopy { [copy setTitle:@"Copy watch address"]; }
// Closing the window leaves the channels on air. The Dock icon brings it back.
- (BOOL)applicationShouldHandleReopen:(id)s hasVisibleWindows:(BOOL)f { [window makeKeyAndOrderFront:nil]; return YES; }
- (void)applicationWillTerminate:(id)n { quitting = YES; [self say:@"Stopping" then:@""]; stop_server(); }
@end

int main(void) {
  @autoreleasepool { [NSApplication sharedApplication]; [NSApp setDelegate:[[App alloc] init]]; [NSApp setActivationPolicy:0]; [NSApp run]; }
  return 0;
}
