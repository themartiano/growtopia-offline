#import <AppKit/AppKit.h>
#import <objc/runtime.h>
#include <stdint.h>
#include <stdio.h>

// The macOS client feeds each typed character to an input dispatcher from
// -[MyOpenGLView keyDown:]. Cmd-V reuses that path so focused game fields keep
// their own length, character and selection rules. The dispatcher, its owner
// and the member offset are located by offline_override.c.
static void *(*get_input_singleton)(void);
static uint32_t character_input_field;
static void (*dispatch_character)(void *, unsigned int);
static void (*original_key_down)(id, SEL, NSEvent *);

static void offline_key_down(id view, SEL selector, NSEvent *event) {
  NSEventModifierFlags modifiers = event.modifierFlags & NSEventModifierFlagDeviceIndependentFlagsMask;
  if (event.keyCode != 9 || (modifiers & NSEventModifierFlagCommand) == 0 ||
      (modifiers & (NSEventModifierFlagControl | NSEventModifierFlagOption)) != 0) {
    original_key_down(view, selector, event);
    return;
  }

  NSString *clipboard = [[NSPasteboard generalPasteboard] stringForType:NSPasteboardTypeString];
  if (clipboard.length == 0) return;

  void *input = get_input_singleton();
  if (input == NULL) return;
  void *character_input = *(void **)((uint8_t *)input + character_input_field);
  if (character_input == NULL) return;

  // The original keyDown path accepts character codes 1...254. Control
  // characters would trigger dialog actions, so paste only visible text.
  NSUInteger limit = MIN(clipboard.length, (NSUInteger)2048);
  for (NSUInteger index = 0; index < limit; ++index) {
    unichar character = [clipboard characterAtIndex:index];
    if (character >= 32 && character <= 254 && character != 127) {
      dispatch_character(character_input, character);
    }
  }
}

int install_offline_paste(void *(*get_input)(void), uint32_t field,
                          void (*dispatch)(void *, unsigned int)) {
  Class view = objc_getClass("MyOpenGLView");
  Method key_down = view == Nil ? NULL : class_getInstanceMethod(view, @selector(keyDown:));
  if (key_down == NULL || get_input == NULL || dispatch == NULL || field == 0) {
    fputs("[offline-override] game text input method unavailable\n", stderr);
    return 0;
  }
  get_input_singleton = get_input;
  character_input_field = field;
  dispatch_character = dispatch;
  original_key_down = (void (*)(id, SEL, NSEvent *))method_getImplementation(key_down);
  method_setImplementation(key_down, (IMP)offline_key_down);
  return 1;
}

// Keep the game responsive while its window is in the background (for
// example while a LAN host plays in another app); App Nap would otherwise
// throttle the client's timers and network loop.
void offline_disable_app_nap(void) {
  static id activity;
  activity = [[NSProcessInfo processInfo]
      beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep | NSActivityLatencyCritical
                        reason:@"Growtopia Offline session"];
  (void)activity;
}

// The client initializes its renderer only when NSApp has a main or key
// window. If the game is launched while another app keeps focus (or the
// session is locked), that never happens and the window stays black. Fall
// back to the game's own window so rendering always starts.
static NSWindow *(*original_main_window)(id, SEL);

static NSWindow *offline_main_window(id app, SEL selector) {
  NSWindow *window = original_main_window(app, selector);
  if (window != nil) return window;
  Class game_view = objc_getClass("MyOpenGLView");
  for (NSWindow *candidate in [app windows]) {
    NSView *content = candidate.contentView;
    if ([content isKindOfClass:game_view]) return candidate;
    for (NSView *child in content.subviews) {
      if ([child isKindOfClass:game_view]) return candidate;
    }
  }
  return nil;
}

void offline_install_window_fallback(void) {
  Method method = class_getInstanceMethod([NSApplication class], @selector(mainWindow));
  if (method == NULL) return;
  original_main_window = (NSWindow * (*)(id, SEL))method_getImplementation(method);
  method_setImplementation(method, (IMP)offline_main_window);
}
