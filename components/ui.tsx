import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAccount } from '../lib/account';
import { brand } from '../lib/brand';
import { BrandMark } from './BrandMark';

const black = { bg: brand.canvas, card: brand.panel, text: brand.ink, border: brand.brightLine, muted: brand.muted, error: '#FDA4AF', accentText: brand.accent };
const white = { bg: '#F7FAFC', card: '#FFFFFF', text: '#111821', border: '#D5E2E7', muted: '#47566A', error: '#9F1239', accentText: brand.accentDeep };

export function useColors() { return useAccount().theme === 'white' ? white : black; }

export function Screen({ children, workspace = false }: { children: ReactNode; workspace?: boolean }) {
  const c = useColors();
  return <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.screen, workspace && styles.workspace] }>
      <View style={[styles.content, workspace && styles.workspaceContent]}>{children}</View>
    </ScrollView>
  </SafeAreaView>;
}
export function Brand() {
  const c = useColors();
  return <BrandMark color={c.text} muted={c.muted} />;
}
export function Heading({ children }: { children: ReactNode }) {
  const c = useColors();
  return <Text accessibilityRole="header" style={{ color: c.text, fontSize: 34, fontWeight: '800' }}>{children}</Text>;
}
export function Copy({ children, error = false }: { children: ReactNode; error?: boolean }) {
  const c = useColors();
  return <Text accessibilityLiveRegion={error ? 'polite' : 'none'} style={{ color: error ? c.error : c.muted, fontSize: 15, lineHeight: 23 }}>{children}</Text>;
}
export function Card({ children }: { children: ReactNode }) {
  const c = useColors();
  return <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>{children}</View>;
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const c = useColors();
  return <View style={{ gap: 7 }}>
    <Text style={{ color: c.text, fontWeight: '600' }}>{label}</Text>
    <TextInput {...props} accessibilityLabel={label} placeholderTextColor={c.muted}
      style={[styles.input, { backgroundColor: c.bg, borderColor: c.border, color: c.text }, props.style]} />
  </View>;
}
export function Button({ label, onPress, disabled, secondary }: {
  label: string; onPress: () => void; disabled?: boolean; secondary?: boolean;
}) {
  const c = useColors();
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} onPress={onPress} disabled={disabled}
    style={({ pressed }) => [styles.button, {
      backgroundColor: secondary ? c.card : brand.accent, borderColor: c.border, opacity: disabled ? .45 : pressed ? .75 : 1,
    }]}>
    <Text style={{ color: secondary ? c.text : brand.onAccent, fontWeight: '700' }}>{label}</Text>
  </Pressable>;
}
export function Loading() {
  const c = useColors();
  return <Screen><ActivityIndicator accessibilityLabel="Loading" color={c.text} /></Screen>;
}
const styles = StyleSheet.create({
  screen: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  content: { width: '100%', maxWidth: 600, gap: 16 },
  workspace: { justifyContent: 'flex-start', paddingVertical: 36 },
  workspaceContent: { maxWidth: 1056, gap: 22 },
  card: { borderWidth: 1, borderRadius: 18, padding: 18, gap: 14 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 13, fontSize: 16 },
  button: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center' },
});
