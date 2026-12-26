import { Image, StyleSheet, Text, View } from 'react-native';
import { brand } from '../lib/brand';

export function BrandMark({ color, muted }: { color: string; muted: string }) {
  return <View style={styles.lockup}>
    <View style={styles.mark}>
      <Image source={require('../assets/images/logo.png')} resizeMode="contain" style={styles.image} />
    </View>
    <View>
      <Text style={[styles.wordmark, { color }]}>grid<Text style={{ color: color === brand.ink ? brand.accent : brand.accentDeep }}>&amp;</Text>logic</Text>
      <Text style={[styles.product, { color: muted }]}>Social Suite</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  lockup: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  mark: { width: 40, height: 40, borderRadius: 10, overflow: 'hidden', backgroundColor: brand.canvas },
  image: { width: '100%', height: '100%' },
  wordmark: { fontWeight: '800', fontSize: 21, letterSpacing: -.8, lineHeight: 23 },
  product: { fontSize: 12, lineHeight: 17 },
});
