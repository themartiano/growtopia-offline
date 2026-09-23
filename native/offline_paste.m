#import <AppKit/AppKit.h>
#import <objc/runtime.h>
#include <stdint.h>
#include <stdio.h>

// The 5.55 macOS client feeds each typed character to this input dispatcher
// from MyOpenGLView.keyDown:. Reuse that path so focused game fields keep their
// own length, character and selection rules.
typedef void *(*InputSingletonGetter)(void);
typedef void (*DispatchCharacter)(void *, unsigned int);
static InputSingletonGetter get_input_singleton;
static DispatchCharacter dispatch_character;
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
  void *character_input = *(void **)((uint8_t *)input + 0x1f0);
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

int install_offline_paste(uintptr_t image_base) {
  Class view = objc_getClass("MyOpenGLView");
  Method key_down = view == Nil ? NULL : class_getInstanceMethod(view, @selector(keyDown:));
  if (key_down == NULL) {
    fputs("[offline-override] game text input method unavailable\n", stderr);
    return 0;
  }
  get_input_singleton = (InputSingletonGetter)(image_base + 0x002dbed8ULL);
  dispatch_character = (DispatchCharacter)(image_base + 0x00694714ULL);
  original_key_down = (void (*)(id, SEL, NSEvent *))method_getImplementation(key_down);
  method_setImplementation(key_down, (IMP)offline_key_down);
  return 1;
}
