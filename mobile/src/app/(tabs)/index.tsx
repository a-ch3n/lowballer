import { SymbolView } from 'expo-symbols';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, Field, Note, Segmented, T, Tap } from '@/components/ui';
import { C, Radius, Space } from '@/constants/theme';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { digitsOf } from '@/lib/format';
import { compressPhoto, MAX_PHOTOS, photoUri, pickPhotos } from '@/lib/photos';
import { useIncomingShare } from '@/lib/share';
import type { AppraiseResponse, CarInputs, ItemInputs, ListingResponse, Mode, Photo, SalvageInputs } from '@/lib/types';

const EMPTY_CAR: CarInputs = { year: '', make: '', model: '', trim: '', mileage: '', asking: '', location: '', seller: 'private', issues: '', desc: '' };
const EMPTY_ITEM: ItemInputs = { name: '', brand: '', condition: 'used - good', asking: '', issues: '', desc: '' };
const EMPTY_SAL: SalvageInputs = { year: '', make: '', model: '', trim: '', mileage: '', damage: '', runs: 'run and drive', title: 'salvage certificate', bid: '', towing: '300', desc: '' };
const FB_LINK = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:facebook\.com|fb\.com|fb\.me)\/\S+/i;

/* Scan: get a listing in (shared from another app, a pasted link, photos or
   text), read its details, check them, run the appraisal. */
export default function ScanScreen() {
  const { me } = useAuth();
  const { share, clear: clearShare } = useIncomingShare();

  const [mode, setMode] = useState<Mode>('car');
  const [link, setLink] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [pasted, setPasted] = useState('');
  const [car, setCar] = useState<CarInputs>(EMPTY_CAR);
  const [item, setItem] = useState<ItemInputs>(EMPTY_ITEM);
  const [sal, setSal] = useState<SalvageInputs>(EMPTY_SAL);

  const [busy, setBusy] = useState<null | 'link' | 'photos' | 'read' | 'run'>(null);
  const [note, setNote] = useState<{ text: string; tone: 'sub' | 'warn' | 'good' } | null>(null);
  const [readNote, setReadNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // ---- a listing shared from another app ----
  useEffect(() => {
    if (!share) return;
    clearShare();
    (async () => {
      const fbUrl = share.url && FB_LINK.test(share.url) ? share.url : share.text.match(FB_LINK)?.[0];
      if (fbUrl && me.linkScan === 'on') {
        setLink(fbUrl);
        await loadLink(fbUrl);
        return;
      }
      const shared: Photo[] = [];
      for (const f of share.files.slice(0, MAX_PHOTOS)) {
        const p = await compressPhoto(f.path, f.width ?? undefined, f.height ?? undefined);
        if (p) shared.push(p);
      }
      const text = [share.text, share.url].filter(Boolean).join('\n');
      setPhotos(shared);
      setPasted(text);
      if (shared.length || text) await read({ images: shared, text });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [share]);

  // ---- link scan (Facebook Marketplace / share links) ----
  async function loadLink(url = link) {
    if (!url.trim()) return;
    setBusy('link');
    setNote(null);
    try {
      const d = await api<ListingResponse>('/api/listing', { body: { url } });
      setPhotos(d.images);
      setPasted(d.text);
      const bits = [`Loaded “${(d.listing.title || 'listing').slice(0, 50)}”`, d.images.length ? `${d.images.length} photos` : 'no photos'];
      const status = d.listing.sold ? ' — Facebook shows it as SOLD.' : d.listing.pending ? ' — Facebook shows it as pending.' : '';
      setNote({ text: bits.join(' · ') + status, tone: status ? 'warn' : 'good' });
      await read({ images: d.images, text: d.text });
    } catch (e) {
      const err = e as ApiError;
      const tail = err.data?.fallback ? ' Add screenshots of the listing instead.' : '';
      setNote({ text: (err.status === 402 ? 'Reading links is a Pro feature. Screenshots work on every plan.' : err.message) + tail, tone: 'warn' });
    } finally {
      setBusy(null);
    }
  }

  // ---- photos ----
  async function addPhotos(source: 'camera' | 'library') {
    setBusy('photos');
    try {
      const { photos: got, skipped } = await pickPhotos(source, MAX_PHOTOS - photos.length);
      setPhotos((cur) => [...cur, ...got].slice(0, MAX_PHOTOS));
      setReadNote(skipped ? `${skipped} photo${skipped > 1 ? 's' : ''} skipped — max ${MAX_PHOTOS}, or couldn't be read.` : null);
    } catch (e) {
      setReadNote((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // ---- read the listing into the form (server-built prompt, not metered) ----
  async function read(src?: { images: Photo[]; text: string }) {
    const images = src?.images ?? photos;
    const text = src?.text ?? pasted;
    if (!images.length && !text.trim()) {
      setReadNote('Add a screenshot or the listing text first.');
      return;
    }
    setBusy('read');
    setReadNote(null);
    try {
      const { fields: j } = await api<{ fields: Record<string, string> }>('/api/extract', {
        body: { mode, text, images: images.map(({ data, type }) => ({ data, type })) },
      });
      const got = mode === 'item' ? j.name || j.asking : j.make || j.model || j.year;
      if (!got) {
        setReadNote("Couldn't read that — try a clearer screenshot or paste more of the listing text.");
        return;
      }
      if (mode === 'car') {
        setCar((c) => ({
          ...c, year: j.year || c.year, make: j.make || c.make, model: j.model || c.model, trim: j.trim || c.trim,
          mileage: digitsOf(j.mileage) || c.mileage, asking: digitsOf(j.asking) || c.asking, location: j.location || c.location,
          seller: j.seller === 'dealer' ? 'dealer' : 'private', issues: [c.issues, j.issues].filter(Boolean).join('; '), desc: j.desc || '',
        }));
      } else if (mode === 'item') {
        setItem((c) => ({
          ...c, name: j.name || c.name, brand: j.brand || c.brand, condition: j.condition || c.condition,
          asking: digitsOf(j.asking) || c.asking, issues: [c.issues, j.issues].filter(Boolean).join('; '), desc: j.desc || '',
        }));
      } else {
        setSal((c) => ({
          ...c, year: j.year || c.year, make: j.make || c.make, model: j.model || c.model, trim: j.trim || c.trim,
          mileage: digitsOf(j.mileage) || c.mileage, damage: j.damage || c.damage, runs: j.runs || c.runs, title: j.title || c.title,
          bid: digitsOf(j.bid) || c.bid, desc: j.desc || '',
        }));
      }
      setReadNote('Details filled in — check them, then run the appraisal.' + (j.error ? ` Heads up: ${String(j.error).slice(0, 160)}` : ''));
    } catch (e) {
      setReadNote((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // ---- run the appraisal (always one metered research call) ----
  const ready =
    mode === 'car' ? !!(car.year && car.make && car.model && car.asking)
    : mode === 'item' ? !!(item.name && item.asking)
    : !!(sal.year && sal.make && sal.model && sal.bid);

  async function run() {
    setBusy('run');
    setError(null);
    try {
      const body =
        mode === 'car'
          ? { analysis: 'vehicle', listing: { ...car, text: pasted }, images: photos.map(({ data, type }) => ({ data, type })) }
          : mode === 'item'
          ? { analysis: 'item', listing: item }
          : { analysis: 'salvage', listing: sal };
      const r = await api<AppraiseResponse>('/api/appraise', { body });
      if (!r.resultId) throw new Error("Your appraisal ran but couldn't be saved. Run it again.");
      router.push(`/appraisal/${r.resultId}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const switchMode = (m: Mode) => {
    setMode(m);
    setReadNote(null);
    setError(null);
  };
  const showLink = mode !== 'salvage' && me.linkScan !== 'off';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          <View style={{ gap: Space.sm }}>
            <T kind="title">Know your number.</T>
            <T kind="sub">Share a listing to Lowballer, paste its link, or snap it. We pull live comps, price the repairs and hand you the offer.</T>
          </View>

          <Segmented<Mode> value={mode} onChange={switchMode} options={[['car', 'Car'], ['item', 'Any item'], ['salvage', 'Copart lot']]} />

          {showLink && (
            <Card style={{ gap: Space.md }}>
              <ScanHead icon="link" title="Link scan" sub="Facebook Marketplace or share link" />
              <View style={{ flexDirection: 'row', gap: Space.sm }}>
                <Field
                  style={{ flex: 1 }}
                  value={link}
                  onChangeText={setLink}
                  placeholder="Paste listing link"
                  autoCapitalize="none"
                  keyboardType="url"
                  editable={me.linkScan === 'on'}
                  onSubmitEditing={() => loadLink()}
                />
                <Tap onPress={() => loadLink()} disabled={busy !== null || me.linkScan !== 'on'} style={styles.go} accessibilityLabel="Load listing">
                  <SymbolView name={{ ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' }} size={18} tintColor={C.accentInk} />
                </Tap>
              </View>
              {me.linkScan === 'pro_only' && <Note>Reading links is a Pro feature. Screenshots work on every plan.</Note>}
              {busy === 'link' && <Note>Loading the listing…</Note>}
              {note && <Note tone={note.tone}>{note.text}</Note>}
            </Card>
          )}

          <Card style={{ gap: Space.md }}>
            <ScanHead icon="camera" title="Photo scan" sub={`Listing screenshots or photos · up to ${MAX_PHOTOS}`} />
            <View style={{ flexDirection: 'row', gap: Space.sm }}>
              <Button label="Camera" kind="ghost" style={{ flex: 1 }} disabled={busy !== null || photos.length >= MAX_PHOTOS} onPress={() => addPhotos('camera')} />
              <Button
                label={photos.length ? `${photos.length}/${MAX_PHOTOS}` : 'Gallery'}
                kind="light"
                style={{ flex: 1 }}
                disabled={busy !== null || photos.length >= MAX_PHOTOS}
                busy={busy === 'photos'}
                onPress={() => addPhotos('library')}
              />
            </View>
            {photos.length > 0 && (
              <View style={styles.thumbs}>
                {photos.map((p, i) => (
                  <View key={i} style={styles.thumb}>
                    <Image source={{ uri: photoUri(p) }} style={StyleSheet.absoluteFill} />
                    <Pressable style={styles.thumbX} onPress={() => setPhotos((cur) => cur.filter((_, j) => j !== i))} accessibilityLabel={`Remove photo ${i + 1}`}>
                      <T style={{ color: '#fff', fontSize: 13, lineHeight: 16 }}>×</T>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </Card>

          <Field value={pasted} onChangeText={setPasted} placeholder="…or paste the listing text" multiline />
          <Button label={busy === 'read' ? 'Reading listing…' : 'Read listing'} kind="light" busy={busy === 'read'} disabled={busy !== null || (!photos.length && !pasted.trim())} onPress={() => read()} />
          {readNote && <Note tone={readNote.startsWith('Details') ? 'good' : 'warn'}>{readNote}</Note>}

          <Card style={{ gap: Space.sm }}>
            <T kind="h2">{mode === 'car' ? 'The car' : mode === 'item' ? 'The item' : 'The lot'}</T>
            {mode === 'car' && (
              <>
                <Pair>
                  <Field value={car.year} onChangeText={(v) => setCar({ ...car, year: v })} placeholder="Year *" keyboardType="number-pad" />
                  <Field value={car.make} onChangeText={(v) => setCar({ ...car, make: v })} placeholder="Make *" />
                </Pair>
                <Pair>
                  <Field value={car.model} onChangeText={(v) => setCar({ ...car, model: v })} placeholder="Model *" />
                  <Field value={car.trim} onChangeText={(v) => setCar({ ...car, trim: v })} placeholder="Trim" />
                </Pair>
                <Pair>
                  <Field value={car.mileage} onChangeText={(v) => setCar({ ...car, mileage: v })} placeholder="Mileage" keyboardType="number-pad" />
                  <Field value={car.asking} onChangeText={(v) => setCar({ ...car, asking: v })} placeholder="Asking price *" keyboardType="number-pad" />
                </Pair>
                <Field value={car.location} onChangeText={(v) => setCar({ ...car, location: v })} placeholder="Location" />
                <Segmented<'private' | 'dealer'> value={car.seller} onChange={(v) => setCar({ ...car, seller: v })} options={[['private', 'Private seller'], ['dealer', 'Dealer']]} />
                <Field value={car.issues} onChangeText={(v) => setCar({ ...car, issues: v })} placeholder="Known issues / needed repairs" multiline />
              </>
            )}
            {mode === 'item' && (
              <>
                <Field value={item.name} onChangeText={(v) => setItem({ ...item, name: v })} placeholder="Item *" />
                <Pair>
                  <Field value={item.brand} onChangeText={(v) => setItem({ ...item, brand: v })} placeholder="Brand" />
                  <Field value={item.asking} onChangeText={(v) => setItem({ ...item, asking: v })} placeholder="Asking price *" keyboardType="number-pad" />
                </Pair>
                <Field value={item.condition} onChangeText={(v) => setItem({ ...item, condition: v })} placeholder="Condition (e.g. used - good)" />
                <Field value={item.issues} onChangeText={(v) => setItem({ ...item, issues: v })} placeholder="Issues / missing accessories" multiline />
              </>
            )}
            {mode === 'salvage' && (
              <>
                <Pair>
                  <Field value={sal.year} onChangeText={(v) => setSal({ ...sal, year: v })} placeholder="Year *" keyboardType="number-pad" />
                  <Field value={sal.make} onChangeText={(v) => setSal({ ...sal, make: v })} placeholder="Make *" />
                </Pair>
                <Pair>
                  <Field value={sal.model} onChangeText={(v) => setSal({ ...sal, model: v })} placeholder="Model *" />
                  <Field value={sal.bid} onChangeText={(v) => setSal({ ...sal, bid: v })} placeholder="Current bid *" keyboardType="number-pad" />
                </Pair>
                <Pair>
                  <Field value={sal.mileage} onChangeText={(v) => setSal({ ...sal, mileage: v })} placeholder="Mileage" keyboardType="number-pad" />
                  <Field value={sal.towing} onChangeText={(v) => setSal({ ...sal, towing: v })} placeholder="Towing est." keyboardType="number-pad" />
                </Pair>
                <Field value={sal.damage} onChangeText={(v) => setSal({ ...sal, damage: v })} placeholder="Damage — e.g. front end, airbags deployed" multiline />
              </>
            )}
            <Button
              label={busy === 'run' ? (mode === 'item' ? 'Searching sold prices…' : 'Searching the market…') : mode === 'salvage' ? 'Run flip check' : 'Run appraisal'}
              busy={busy === 'run'}
              disabled={!ready || busy !== null}
              onPress={run}
              style={{ marginTop: Space.sm }}
            />
            {busy === 'run' && <Note>Live web search in progress — 30–90 seconds.</Note>}
            {error && <Note tone="warn">{error}</Note>}
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ScanHead({ icon, title, sub }: { icon: 'link' | 'camera'; title: string; sub: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Space.md }}>
      <View style={[styles.icon, icon === 'link' ? { backgroundColor: 'rgba(46,91,255,0.16)' } : { backgroundColor: 'rgba(255,255,255,0.08)' }]}>
        <SymbolView
          name={icon === 'link' ? { ios: 'link', android: 'link', web: 'link' } : { ios: 'camera', android: 'photo_camera', web: 'photo_camera' }}
          size={20}
          tintColor={icon === 'link' ? C.accentText : C.ink}
        />
      </View>
      <View style={{ flex: 1 }}>
        <T kind="h2" style={{ fontSize: 17 }}>{title}</T>
        <T kind="sub">{sub}</T>
      </View>
    </View>
  );
}

function Pair({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', gap: Space.sm }}>{Array.isArray(children) ? children.map((c, i) => <View key={i} style={{ flex: 1 }}>{c}</View>) : children}</View>;
}

const styles = StyleSheet.create({
  // On web the tab bar floats over the top of the screen (native puts it at the bottom).
  page: { padding: Space.lg, gap: Space.lg, paddingBottom: 48, paddingTop: Platform.OS === 'web' ? 72 : Space.lg },
  go: { width: 50, borderRadius: Radius.sm + 2, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  thumb: { width: 60, height: 60, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: C.line2 },
  thumbX: { position: 'absolute', top: 3, right: 3, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(10,11,13,0.8)', alignItems: 'center', justifyContent: 'center' },
});
