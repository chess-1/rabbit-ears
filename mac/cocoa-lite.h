// The few pieces of the Mac's own toolkit that RabbitEars.m uses, for building the app on a computer that is not a Mac.
#include <stdbool.h>
#include <stddef.h>
typedef bool BOOL; typedef unsigned long NSUInteger; typedef long NSInteger; typedef double CGFloat;
#define YES ((BOOL)1)
#define NO ((BOOL)0)
#define nil ((id)0)
typedef struct CGPoint { CGFloat x, y; } NSPoint; typedef struct CGSize { CGFloat width, height; } NSSize; typedef struct CGRect { NSPoint origin; NSSize size; } NSRect;
#define NSTextAlignmentCenter 1   /* on Apple silicon; Intel differs */
static inline NSSize NSMakeSize(CGFloat w, CGFloat h) { NSSize s = {w, h}; return s; }
static inline NSRect NSMakeRect(CGFloat x, CGFloat y, CGFloat w, CGFloat h) { NSRect r = {{x, y}, {w, h}}; return r; }
@class NSString, NSDictionary, NSError;
__attribute__((objc_root_class)) @interface NSObject { Class isa; }
+ (id)alloc; + (Class)class; - (id)init; - (id)retain; - (oneway void)release; - (BOOL)isKindOfClass:(Class)c; - (BOOL)isEqual:(id)o; - (id)valueForKeyPath:(NSString *)k;
- (void)performSelectorInBackground:(SEL)s withObject:(id)o; - (void)performSelectorOnMainThread:(SEL)s withObject:(id)o waitUntilDone:(BOOL)w; - (void)performSelector:(SEL)s withObject:(id)o afterDelay:(double)d;
@end
@interface NSString : NSObject
- (NSUInteger)length; - (NSString *)substringFromIndex:(NSUInteger)i; - (BOOL)hasPrefix:(NSString *)s; - (id)componentsSeparatedByString:(NSString *)s; - (NSString *)stringByAppendingString:(NSString *)s; - (NSString *)stringByAppendingPathComponent:(NSString *)s; - (const char *)fileSystemRepresentation;
+ (id)stringWithFormat:(NSString *)f, ...; + (id)stringWithUTF8String:(const char *)s; + (id)stringWithContentsOfFile:(NSString *)p encoding:(NSUInteger)e error:(NSError **)x;
@end
@interface NSConstantString : NSString @end
@interface NSArray : NSObject - (NSUInteger)count; - (id)objectAtIndex:(NSUInteger)i; @end
@interface NSDictionary : NSObject - (id)objectForKey:(id)k; @end
@interface NSURL : NSObject + (id)URLWithString:(NSString *)s; - (NSString *)scheme; @end
@interface NSURLRequest : NSObject + (id)requestWithURL:(NSURL *)u; - (NSURL *)URL; @end
@interface NSData : NSObject + (id)dataWithContentsOfURL:(NSURL *)u options:(NSUInteger)o error:(NSError **)e; @end
@interface NSJSONSerialization : NSObject + (id)JSONObjectWithData:(NSData *)d options:(NSUInteger)o error:(NSError **)e; @end
@interface NSBundle : NSObject + (NSBundle *)mainBundle; - (NSString *)bundlePath; - (NSString *)resourcePath; @end
@interface NSTimer : NSObject + (NSTimer *)scheduledTimerWithTimeInterval:(double)t target:(id)o selector:(SEL)s userInfo:(id)i repeats:(BOOL)r; @end
extern NSString *NSHomeDirectory(void);
@interface NSColor : NSObject + (NSColor *)secondaryLabelColor; + (NSColor *)colorWithSRGBRed:(CGFloat)r green:(CGFloat)g blue:(CGFloat)b alpha:(CGFloat)a; @end
@interface NSFont : NSObject + (NSFont *)systemFontOfSize:(CGFloat)s; + (NSFont *)boldSystemFontOfSize:(CGFloat)s; @end
@interface NSImage : NSObject @end
@interface NSAppearance : NSObject + (NSAppearance *)appearanceNamed:(NSString *)n; @end
@interface NSView : NSObject - (id)initWithFrame:(NSRect)r; - (void)addSubview:(NSView *)v; - (NSRect)bounds; - (void)setAutoresizingMask:(NSUInteger)m; - (void)setHidden:(BOOL)h; @end
@interface NSImageView : NSView - (void)setImage:(NSImage *)i; @end
@interface NSControl : NSView - (void)setStringValue:(NSString *)s; - (void)setFont:(NSFont *)f; - (void)setAlignment:(NSInteger)a; @end
@interface NSTextField : NSControl - (void)setBezeled:(BOOL)b; - (void)setDrawsBackground:(BOOL)b; - (void)setEditable:(BOOL)b; - (void)setSelectable:(BOOL)b; - (void)setTextColor:(NSColor *)c; @end
@interface NSWindow : NSObject
- (id)initWithContentRect:(NSRect)r styleMask:(NSUInteger)m backing:(NSUInteger)b defer:(BOOL)d; - (NSView *)contentView; - (void)setTitle:(NSString *)s; - (void)setReleasedWhenClosed:(BOOL)b; - (void)center; - (void)setContentMinSize:(NSSize)s; - (void)setAppearance:(NSAppearance *)a; - (void)setBackgroundColor:(NSColor *)c; - (BOOL)setFrameAutosaveName:(NSString *)n; - (BOOL)makeFirstResponder:(id)r; - (void)makeKeyAndOrderFront:(id)s;
@end
@class NSMenu;
@interface NSMenuItem : NSObject - (void)setSubmenu:(NSMenu *)m; - (void)setTarget:(id)t; @end
@interface NSMenu : NSObject - (id)initWithTitle:(NSString *)s; - (NSMenuItem *)addItemWithTitle:(NSString *)s action:(SEL)a keyEquivalent:(NSString *)k; @end
@interface NSAlert : NSObject - (void)setMessageText:(NSString *)s; - (void)setInformativeText:(NSString *)s; - (NSInteger)runModal; @end
@interface NSWorkspace : NSObject + (NSWorkspace *)sharedWorkspace; - (BOOL)openURL:(NSURL *)u; @end
@interface NSApplication : NSObject
+ (NSApplication *)sharedApplication; - (NSImage *)applicationIconImage; - (void)setMainMenu:(NSMenu *)m; - (void)activateIgnoringOtherApps:(BOOL)b; - (void)terminate:(id)s; - (void)setDelegate:(id)d; - (BOOL)setActivationPolicy:(NSInteger)p; - (void)run;
@end
extern NSApplication *NSApp;
@interface NSOpenPanel : NSObject + (NSOpenPanel *)openPanel; - (void)setCanChooseFiles:(BOOL)b; - (void)setCanChooseDirectories:(BOOL)b; - (void)setAllowsMultipleSelection:(BOOL)b; - (NSInteger)runModal; - (NSArray *)URLs; @end
@interface WKNavigationAction : NSObject - (NSURLRequest *)request; @end
@interface WKOpenPanelParameters : NSObject - (BOOL)allowsMultipleSelection; @end
@interface WKWebView : NSView - (id)loadRequest:(NSURLRequest *)r; - (void)setUIDelegate:(id)d; - (void)setNavigationDelegate:(id)d; @end
