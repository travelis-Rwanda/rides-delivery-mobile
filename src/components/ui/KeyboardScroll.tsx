import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import {
  Keyboard,
  Platform,
  type ScrollViewInstance,
  type TextInputInstance,
} from 'react-native';

import { usePalette } from '../../hooks/usePalette';
import { ScrollArea } from './ScrollInteraction';
import { inputScrollAdjustment } from './keyboardGeometry';

export const KeyboardInputContext = createContext<{
  focus: (input: TextInputInstance | null) => void;
  blur: (input: TextInputInstance | null) => void;
} | null>(null);

/** Keep the focused input inside the actual scroll viewport, above any footer. */
export function KeyboardScroll({
  children,
  backgroundColor,
  keyboardOnly = false,
}: PropsWithChildren<{ backgroundColor?: string; keyboardOnly?: boolean }>) {
  const palette = usePalette();
  const scroll = useRef<ScrollViewInstance>(null);
  const focused = useRef<TextInputInstance | null>(null);
  const offset = useRef(0);
  const frame = useRef<number | undefined>(undefined);
  const [keyboardOpen, setKeyboardOpen] = useState(
    () => keyboardOnly && Platform.OS !== 'web' && Keyboard.isVisible(),
  );
  const [webKeyboardInset, setWebKeyboardInset] = useState(0);
  const scrollEnabled = !keyboardOnly || keyboardOpen;

  useEffect(() => {
    if (!keyboardOnly) return;

    function hideKeyboard() {
      setKeyboardOpen(false);
      if (frame.current !== undefined) {
        cancelAnimationFrame(frame.current);
        frame.current = undefined;
      }
      if (offset.current !== 0) {
        scroll.current?.scrollTo({ y: 0, animated: false });
        offset.current = 0;
      }
    }

    if (Platform.OS === 'web') {
      const viewport = window.visualViewport;
      if (!viewport) return;

      const onResize = () => {
        const inset = window.innerHeight - viewport.height;
        if (focused.current && viewport.scale === 1 && inset > 80) {
          setWebKeyboardInset(inset);
          setKeyboardOpen(true);
        } else {
          setWebKeyboardInset(0);
          hideKeyboard();
        }
      };
      viewport.addEventListener('resize', onResize);
      return () => viewport.removeEventListener('resize', onResize);
    }

    const show = Keyboard.addListener('keyboardDidShow', () =>
      setKeyboardOpen(true),
    );
    const hide = Keyboard.addListener('keyboardDidHide', hideKeyboard);
    return () => {
      show.remove();
      hide.remove();
    };
  }, [keyboardOnly]);

  const ensureVisible = useCallback(() => {
    if (!scrollEnabled || Platform.OS === 'web') return;
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      const viewport = scroll.current;
      const input = focused.current;
      if (!viewport || !input) return;
      viewport.measureInWindow((_x, top, _width, height) => {
        if (height <= 0) return;
        input.measureInWindow((_inputX, inputTop, _inputWidth, inputHeight) => {
          if (
            focused.current !== input ||
            scroll.current !== viewport ||
            (keyboardOnly && !Keyboard.isVisible())
          )
            return;
          const delta = inputScrollAdjustment(
            { top, height },
            { top: inputTop, height: inputHeight },
          );
          if (Math.abs(delta) > 1)
            viewport.scrollTo({
              y: Math.max(0, offset.current + delta),
              animated: true,
            });
        });
      });
    });
  }, [keyboardOnly, scrollEnabled]);

  useEffect(() => {
    if (keyboardOnly && keyboardOpen) ensureVisible();
  }, [ensureVisible, keyboardOnly, keyboardOpen]);

  useEffect(
    () => () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
      focused.current = null;
    },
    [],
  );

  const inputs = useMemo(
    () => ({
      focus(input: TextInputInstance | null) {
        focused.current = input;
        ensureVisible();
      },
      blur(input: TextInputInstance | null) {
        if (focused.current === input) focused.current = null;
      },
    }),
    [ensureVisible],
  );

  return (
    <KeyboardInputContext.Provider value={inputs}>
      <ScrollArea
        ref={scroll}
        style={{
          flex: 1,
          backgroundColor: backgroundColor ?? palette.background,
          marginBottom: keyboardOnly ? webKeyboardInset : undefined,
        }}
        contentContainerStyle={{ flexGrow: 1 }}
        scrollEnabled={scrollEnabled}
        bounces={keyboardOnly ? false : undefined}
        overScrollMode={keyboardOnly ? 'never' : undefined}
        scrollsChildToFocus={keyboardOnly ? false : undefined}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="none"
        automaticallyAdjustKeyboardInsets={false}
        showsVerticalScrollIndicator={false}
        onScroll={(event) => {
          offset.current = event.nativeEvent.contentOffset.y;
        }}
        onLayout={ensureVisible}
        onKeyboardDidShow={ensureVisible}
        onContentSizeChange={ensureVisible}
      >
        {children}
      </ScrollArea>
    </KeyboardInputContext.Provider>
  );
}
