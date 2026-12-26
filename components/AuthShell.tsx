import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useColors } from './ui';
import { brand } from '../lib/brand';
import { BrandMark } from './BrandMark';

const accent = brand.accent;

function Hero() {
  return <View style={styles.hero}>
    <BrandMark color={brand.ink} muted={brand.muted} />
    <View style={styles.heroCopy}>
      <Text style={styles.heroHeading}>Your social{'\n'}workspace.</Text>
      <Text style={styles.heroBody}>Plan content, manage client accounts, and keep your publishing queue in view.</Text>
    </View>
    <View aria-hidden style={styles.art}>
      {Array.from({ length: 24 }, (_, index) => {
        const colors: Record<number, string> = { 3: '#103644', 4: '#177283', 9: '#177283', 10: accent, 11: '#00ABBA', 15: '#103644', 16: '#00ABBA', 17: '#177283', 22: '#103644' };
        return <View key={index} style={[styles.tile, { backgroundColor: colors[index] ?? brand.line }]} />;
      })}
    </View>
  </View>;
}

export function AuthShell({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const wide = width >= 880;
  const c = useColors();
  const canvas = c.bg === brand.canvas ? brand.canvas : '#EAF1F5';
  return <SafeAreaView style={[styles.safe, { backgroundColor: canvas }]}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.scroll, { padding: wide ? 32 : 20 }]}>
      <View style={[
        styles.shell,
        wide && styles.wide,
        { backgroundColor: c.bg, borderColor: c.border },
      ]}>
        {wide && <Hero />}
        <View style={[styles.form, wide ? styles.wideForm : styles.narrowForm]}>
          {!wide && <BrandMark color={c.text} muted={c.muted} />}
          {children}
        </View>
      </View>
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  shell: { width: '100%', maxWidth: 510, borderRadius: 24, borderWidth: 1, overflow: 'hidden' },
  wide: { flexDirection: 'row', maxWidth: 1056, minHeight: 600, borderRadius: 28 },
  hero: { flex: 0.98, padding: 42, backgroundColor: brand.surface, justifyContent: 'space-between', gap: 36 },
  heroCopy: { gap: 14 },
  heroHeading: { color: brand.ink, fontSize: 54, fontWeight: '800', letterSpacing: -3, lineHeight: 57 },
  heroBody: { color: brand.muted, fontSize: 16, lineHeight: 24, maxWidth: 290 },
  art: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 6, rowGap: 6, width: 290 },
  tile: { width: 42, height: 30, borderRadius: 6 },
  form: { justifyContent: 'center', gap: 22 },
  wideForm: { flex: 1, paddingVertical: 40, paddingHorizontal: 48 },
  narrowForm: { paddingVertical: 26, paddingHorizontal: 24 },
});
