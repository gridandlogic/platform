import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { findTimeZones, resolveTimeZone } from '../lib/timezones';
import { Copy, Field, useColors } from './ui';

export function CompanyTimeZone({ value, onChange }: { value: string; onChange: (zone: string) => void }) {
  const c = useColors();
  const [searching, setSearching] = useState(false);
  const suggestions = searching ? findTimeZones(value) : [];
  const resolved = resolveTimeZone(value);
  return <View style={{ gap: 8 }}>
    <Field label="Time zone" value={value} onChangeText={(next) => { setSearching(true); onChange(next); }}
      placeholder="Search a city, e.g. Karachi or Tokyo" autoCapitalize="none" autoCorrect={false} />
    {!!resolved && resolved !== value.trim() && <Copy>Uses {resolved}</Copy>}
    {suggestions.filter((zone) => zone !== value).map((zone) =>
      <Pressable key={zone} accessibilityRole="button" onPress={() => { onChange(zone); setSearching(false); }}
        style={{ borderColor: c.border, borderWidth: 1, padding: 11, borderRadius: 8 }}>
        <Text style={{ color: c.accentText, fontWeight: '600' }}>{zone.replace(/_/g, ' ')}</Text>
      </Pressable>)}
    {searching && !resolved && value.trim().length > 1 && !suggestions.length &&
      <Copy>Use a region and city, such as Asia/Karachi or America/New_York.</Copy>}
  </View>;
}
