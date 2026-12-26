import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { authRedirect, errorMessage, googleSignIn } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { brand } from '../lib/brand';
import { AuthShell } from './AuthShell';
import { useColors } from './ui';

type Mode = 'login' | 'signup' | 'forgot';
const titles: Record<Mode, string> = { login: 'Sign in', signup: 'Create an account', forgot: 'Reset your password' };
const subtitles: Record<Mode, string> = {
  login: 'Use your account to open the Social Suite.',
  signup: 'Enter your details to get started.',
  forgot: 'Enter your account email and we’ll send you a reset link.',
};

function Input({ label, action, ...props }: TextInputProps & {
  label: string; action?: { label: string; onPress: () => void };
}) {
  const c = useColors();
  const [focused, setFocused] = useState(false);
  return <View style={styles.field}>
    <Text style={[styles.label, { color: c.text }]}>{label}</Text>
    <View style={[styles.fieldBox, { backgroundColor: c.card, borderColor: focused ? c.accentText : c.border }]}>
      <TextInput {...props} accessibilityLabel={label} placeholderTextColor={c.muted}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        style={[styles.input, { color: c.text }]} />
      {action && <Pressable accessibilityRole="button" accessibilityLabel={action.label + ' password'}
        hitSlop={5} onPress={action.onPress} style={styles.fieldAction}>
        <Text style={[styles.actionText, { color: c.text }]}>{action.label}</Text>
      </Pressable>}
    </View>
  </View>;
}

function explainFailure(failure: unknown) {
  const code = typeof failure === 'object' && failure !== null && 'code' in failure ? failure.code : undefined;
  if (code === 'invalid_credentials') return 'The email or password didn’t match. Try again or reset your password.';
  if (code === 'email_not_confirmed') return 'Confirm your email before signing in. Check your inbox for the confirmation link.';
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') {
    return 'Too many requests. Wait a minute before trying again.';
  }
  return errorMessage(failure);
}

export function AuthForm({ mode }: { mode: Mode }) {
  const c = useColors();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState<'email' | 'google' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function run(kind: 'email' | 'google', work: () => Promise<void>) {
    if (busy) return;
    setBusy(kind);
    setError('');
    setNotice('');
    try { await work(); }
    catch (failure) { setError(explainFailure(failure)); }
    finally { setBusy(null); }
  }

  async function submit() {
    const address = email.trim();
    if (!address.includes('@') || (mode !== 'forgot' && !password)) {
      throw new Error(mode === 'forgot' ? 'Enter your account email.' : 'Enter your email and password.');
    }
    if (mode === 'signup' && !name.trim()) throw new Error('Enter your name so a super admin can identify your request.');
    if (mode === 'signup' && password.length < 8) throw new Error('Use at least eight characters for your password.');
    if (mode === 'login') {
      const { error: failure } = await supabase.auth.signInWithPassword({ email: address, password });
      if (failure) throw failure;
    } else if (mode === 'signup') {
      const { data, error: failure } = await supabase.auth.signUp({
        email: address, password, options: { emailRedirectTo: authRedirect('callback'), data: { full_name: name.trim() } },
      });
      if (failure) throw failure;
      if (!data.session) setNotice('Confirm your email on this device. A super admin will then review your access.');
    } else {
      const { error: failure } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: authRedirect('reset-password') });
      if (failure) throw failure;
      setNotice('If the address has an account, open the reset link in this same browser or app.');
    }
  }

  return <AuthShell>
    <View style={styles.headingGroup}>
      <Text accessibilityRole="header" style={[styles.heading, { color: c.text }]}>{titles[mode]}</Text>
      <Text style={[styles.body, { color: c.muted }]}>{subtitles[mode]}</Text>
    </View>
    <View style={styles.fields}>
      {mode === 'signup' && <Input label="Full name" autoComplete="name" value={name} maxLength={120} onChangeText={setName} />}
      <Input label="Email address" autoCapitalize="none" autoCorrect={false} autoComplete="email" keyboardType="email-address"
        returnKeyType={mode === 'forgot' ? 'go' : 'next'} placeholder="you@example.com" value={email} onChangeText={setEmail}
        onSubmitEditing={mode === 'forgot' ? () => void run('email', submit) : undefined} />
      {mode !== 'forgot' && <Input label="Password" secureTextEntry={!visible} autoCapitalize="none" autoCorrect={false}
        action={{ label: visible ? 'Hide' : 'Show', onPress: () => setVisible(!visible) }}
        autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} returnKeyType="go"
        value={password} onChangeText={setPassword} onSubmitEditing={() => void run('email', submit)} />}
      {mode === 'login' && <Pressable accessibilityRole="link" hitSlop={8} style={styles.forgot}
        onPress={() => router.push('/forgot-password')}>
        <Text style={[styles.link, { color: c.text }]}>Forgot password?</Text>
      </Pressable>}
    </View>
    {!!(error || notice) && <View style={[styles.message, { backgroundColor: c.card, borderColor: error ? c.error : c.border }]}>
      <Text accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion="polite"
        style={[styles.body, { color: error ? c.error : c.text }]}>{error || notice}</Text>
    </View>}
    <View style={styles.actions}>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!busy, busy: busy === 'email' }}
        onPress={() => void run('email', submit)} disabled={!!busy}
        style={({ pressed }) => [styles.button, styles.primary, { opacity: busy ? .67 : pressed ? .87 : 1 }]}>
        {busy === 'email' && <ActivityIndicator color={brand.onAccent} />}
        <Text style={styles.primaryText}>{mode === 'forgot' ? 'Send reset link' : titles[mode]}</Text>
      </Pressable>
      {mode !== 'forgot' && <>
        <View style={styles.divider} aria-hidden>
          <View style={[styles.line, { backgroundColor: c.border }]} />
          <Text style={{ color: c.muted, fontSize: 12 }}>or</Text>
          <View style={[styles.line, { backgroundColor: c.border }]} />
        </View>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!busy, busy: busy === 'google' }}
          onPress={() => void run('google', googleSignIn)} disabled={!!busy}
          style={({ pressed }) => [styles.button, { borderColor: c.border, borderWidth: 1, opacity: busy ? .67 : pressed ? .78 : 1 }]}>
          {busy === 'google' && <ActivityIndicator color={c.text} />}
          <Text style={[styles.actionText, { color: c.text }]}>Continue with Google</Text>
        </Pressable>
      </>}
    </View>
    <View style={styles.footer}>
      {mode !== 'forgot' && <Text style={[styles.body, { color: c.muted }]}>{mode === 'login' ? 'New here?' : 'Already have an account?'}</Text>}
      <Pressable accessibilityRole="link" hitSlop={8} onPress={() => mode === 'login' ? router.push('/signup') : router.replace('/login')}>
        <Text style={[styles.link, { color: c.text }]}>{mode === 'login' ? 'Create an account' : 'Back to sign in'}</Text>
      </Pressable>
    </View>
  </AuthShell>;
}

const styles = StyleSheet.create({
  headingGroup: { gap: 7 },
  heading: { fontSize: 38, fontWeight: '800', letterSpacing: -1.5, lineHeight: 45 },
  body: { fontSize: 14, lineHeight: 21 },
  fields: { gap: 15 },
  field: { gap: 7 },
  label: { fontWeight: '700', fontSize: 14 },
  fieldBox: { borderWidth: 1, borderRadius: 10, flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  input: { flex: 1, minHeight: 48, paddingHorizontal: 13, fontSize: 16 },
  fieldAction: { paddingHorizontal: 12, paddingVertical: 10 },
  actionText: { fontWeight: '700', fontSize: 14 },
  link: { fontWeight: '700', fontSize: 14, lineHeight: 21, textDecorationLine: 'underline' },
  forgot: { alignSelf: 'flex-end' },
  message: { borderWidth: 1, borderRadius: 9, paddingVertical: 9, paddingHorizontal: 12 },
  actions: { gap: 13 },
  button: { minHeight: 48, borderRadius: 10, paddingHorizontal: 12, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
  primary: { backgroundColor: brand.accent },
  primaryText: { color: brand.onAccent, fontWeight: '800', fontSize: 15 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  line: { height: 1, flex: 1 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 },
});
