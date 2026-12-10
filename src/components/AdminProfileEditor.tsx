import React, { useState, useRef } from 'react';
import {
  Plus,
  Edit3,
  Trash2,
  Eye,
  EyeOff,
  Upload,
  ArrowLeft,
  ArrowRight,
  Star,
  Check,
  X,
  Image as ImageIcon,
  Video,
  Search,
  Sparkles,
  Save,
  Dices,
  ExternalLink,
} from 'lucide-react';
import { Profile, AvailabilityStatus } from '../types';
import {
  isProfilePhotoVerified,
  isProfileVip,
  isProfileFeatured,
  randomizeMemberSince,
  resolveMemberSince,
} from '../utils/profileUtils';
import { IdVerifiedBadge } from './IdVerifiedBadge';

interface AdminProfileEditorProps {
  profiles: Profile[];
  providerStatuses: Record<string, string>;
  onSaveProfile: (profile: Profile) => void;
  onDeleteProfile: (profileId: string) => void;
  onSetAvailability: (profileId: string, status: AvailabilityStatus) => void;
}

type PrimaryCategory = 'Female Escort' | 'Gay' | 'Trans' | 'Massage Therapist';

const DEFAULT_FALLBACK_IMAGE = '/assets/images/portrait_alei_main.jpg';

async function compressImageToDataUrl(file: File, maxDim = 840, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const src = ev.target?.result as string;
      if (!src) {
        reject(new Error('Failed to read file'));
        return;
      }
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(src);
      img.src = src;
    };
    reader.onerror = () => reject(new Error('File read error'));
    reader.readAsDataURL(file);
  });
}

function createEmptyProfile(): Profile {
  const id = `prof_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    name: '',
    age: 25,
    distance: 'Nearby',
    distanceMeters: 600,
    isOnline: true,
    availabilityStatus: 'available',
    isHidden: false,
    isIdVerified: true,
    lastActive: 'Active now',
    image: DEFAULT_FALLBACK_IMAGE,
    album: [],
    headline: '',
    bio: '',
    rates: '',
    lookingFor: ['Dates', 'Right Now'],
    tribes: ['Discreet'],
    height: "5'10\"",
    weight: '165 lbs',
    bodyType: 'Athletic',
    relationshipStatus: 'Single',
    position: 'Versatile',
    ethnicity: 'Mixed',
    locationCity: 'Local',
    health: {
      testedDate: 'Recent',
      prep: true,
      covidVaccinated: true,
    },
    social: {},
    escortInfo: {
      services: ['Incall', 'Outcall', 'Companionship'],
      languages: ['English'],
      intoTags: ['Dinner Dates', 'Overnights'],
    },
    updatedAt: Date.now(),
  };
}

function getPrimaryCategory(p: Profile): PrimaryCategory {
  if (p.tribes.includes('Female Escort')) return 'Female Escort';
  if (p.tribes.includes('Trans')) return 'Trans';
  if (p.tribes.includes('Massage Therapist')) return 'Massage Therapist';
  return 'Gay';
}

export const AdminProfileEditor: React.FC<AdminProfileEditorProps> = ({
  profiles,
  providerStatuses,
  onSaveProfile,
  onDeleteProfile,
  onSetAvailability,
}) => {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'visible' | 'hidden' | 'Female Escort' | 'Gay' | 'Trans' | 'Massage Therapist'>('all');
  const [editingProfile, setEditingProfile] = useState<Profile | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [newPhotoUrlInput, setNewPhotoUrlInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  const [primaryCat, setPrimaryCat] = useState<PrimaryCategory>('Gay');
  const [extraTribesText, setExtraTribesText] = useState('');
  const [lookingForText, setLookingForText] = useState('');
  const [servicesText, setServicesText] = useState('');
  const [languagesText, setLanguagesText] = useState('');
  const [intoTagsText, setIntoTagsText] = useState('');

  const photoUploadRef = useRef<HTMLInputElement>(null);
  const videoUploadRef = useRef<HTMLInputElement>(null);

  const openEditor = (p: Profile, isNew: boolean) => {
    const cat = getPrimaryCategory(p);
    const otherTribes = (p.tribes || []).filter(
      (t) => t !== 'Female Escort' && t !== 'Trans' && t !== 'Massage Therapist'
    );
    setEditingProfile({
      ...p,
      album: Array.isArray(p.album) && p.album.length > 0 ? [...p.album] : p.image ? [p.image] : [],
      escortInfo: p.escortInfo ? { ...p.escortInfo } : {},
      health: p.health ? { ...p.health } : { testedDate: 'Recent', prep: true, covidVaccinated: true },
      social: p.social ? { ...p.social } : {},
    });
    setIsCreatingNew(isNew);
    setPrimaryCat(cat);
    setExtraTribesText(otherTribes.join(', '));
    setLookingForText((p.lookingFor || []).join(', '));
    setServicesText((p.escortInfo?.services || []).join(', '));
    setLanguagesText((p.escortInfo?.languages || []).join(', '));
    setIntoTagsText((p.escortInfo?.intoTags || []).join(', '));
    setNewPhotoUrlInput('');
    setFormError(null);
  };

  const showSuccessToast = (msg: string) => {
    setSaveToast(msg);
    setTimeout(() => setSaveToast(null), 2600);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProfile) return;
    if (!editingProfile.name.trim()) {
      setFormError('Profile name is required.');
      return;
    }

    const parsedExtraTribes = extraTribesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const finalTribes = Array.from(
      new Set([
        ...(primaryCat === 'Female Escort'
          ? ['Female Escort']
          : primaryCat === 'Trans'
          ? ['Trans']
          : primaryCat === 'Massage Therapist'
          ? ['Massage Therapist']
          : []),
        ...parsedExtraTribes,
      ])
    );

    const cleanAlbum = (editingProfile.album || [])
      .map((u) => (typeof u === 'string' ? u.trim() : ''))
      .filter(Boolean);
    const primaryImage =
      (editingProfile.image || '').trim() || cleanAlbum[0] || DEFAULT_FALLBACK_IMAGE;
    const mergedAlbum = cleanAlbum.includes(primaryImage)
      ? cleanAlbum
      : [primaryImage, ...cleanAlbum];
    const cleanVideoUrl = editingProfile.videoUrl ? editingProfile.videoUrl.trim() : undefined;
    const cleanVideoThumb = editingProfile.videoThumbnail
      ? editingProfile.videoThumbnail.trim()
      : cleanVideoUrl
      ? primaryImage
      : undefined;

    const availability = editingProfile.availabilityStatus || 'available';

    const finalized: Profile = {
      ...editingProfile,
      name: editingProfile.name.trim(),
      age: Math.max(18, Math.min(99, Number(editingProfile.age) || 24)),
      image: primaryImage,
      album: mergedAlbum,
      videoUrl: cleanVideoUrl || undefined,
      videoThumbnail: cleanVideoThumb || undefined,
      tribes: finalTribes,
      lookingFor: lookingForText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      availabilityStatus: availability,
      isOnline: availability !== 'offline',
      lastActive:
        availability === 'available'
          ? 'Active now'
          : availability === 'in_session'
          ? 'In Session'
          : 'Offline',
      escortInfo: {
        ...(editingProfile.escortInfo || {}),
        services: servicesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        languages: languagesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        intoTags: intoTagsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      },
      updatedAt: Date.now(),
    };

    onSaveProfile(finalized);
    showSuccessToast(
      isCreatingNew
        ? `Created ${finalized.name} — live on display`
        : `Saved ${finalized.name} — pushed to live display`
    );
    setEditingProfile(null);
    setIsCreatingNew(false);
  };

  const handleUploadGalleryPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !editingProfile) return;
    try {
      const compressed: string[] = [];
      for (const file of files.slice(0, 6)) {
        const dataUrl = await compressImageToDataUrl(file);
        compressed.push(dataUrl);
      }
      setEditingProfile((prev) => {
        if (!prev) return prev;
        const nextAlbum = [...(prev.album || []), ...compressed].slice(0, 20);
        const nextMain = prev.image === DEFAULT_FALLBACK_IMAGE ? compressed[0] : prev.image;
        return {
          ...prev,
          image: nextMain,
          album: nextAlbum,
        };
      });
    } catch {
      setFormError('Could not process uploaded image.');
    }
    e.target.value = '';
  };

  const handleAddPhotoUrl = () => {
    const url = newPhotoUrlInput.trim();
    if (!url || !editingProfile) return;
    setEditingProfile((prev) => {
      if (!prev) return prev;
      const nextAlbum = prev.album.includes(url) ? prev.album : [...prev.album, url].slice(0, 20);
      return {
        ...prev,
        image: prev.image === DEFAULT_FALLBACK_IMAGE ? url : prev.image,
        album: nextAlbum,
      };
    });
    setNewPhotoUrlInput('');
  };

  const handleSetMainPhoto = (url: string) => {
    if (!editingProfile) return;
    const rest = editingProfile.album.filter((u) => u !== url);
    setEditingProfile({
      ...editingProfile,
      image: url,
      album: [url, ...rest],
    });
  };

  const handleMovePhoto = (idx: number, dir: -1 | 1) => {
    if (!editingProfile) return;
    const target = idx + dir;
    if (target < 0 || target >= editingProfile.album.length) return;
    const next = [...editingProfile.album];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setEditingProfile({
      ...editingProfile,
      image: next[0] || editingProfile.image,
      album: next,
    });
  };

  const handleRemovePhoto = (idx: number) => {
    if (!editingProfile) return;
    const removed = editingProfile.album[idx];
    const next = editingProfile.album.filter((_, i) => i !== idx);
    const nextMain =
      removed === editingProfile.image ? next[0] || DEFAULT_FALLBACK_IMAGE : editingProfile.image;
    setEditingProfile({
      ...editingProfile,
      image: nextMain,
      album: next,
    });
  };

  const handleUploadVideoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingProfile) return;
    if (file.size <= 10 * 1024 * 1024) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const dataUrl = ev.target?.result as string;
        if (dataUrl) {
          setEditingProfile((prev) => (prev ? { ...prev, videoUrl: dataUrl } : prev));
        }
      };
      reader.readAsDataURL(file);
    } else {
      setEditingProfile((prev) =>
        prev ? { ...prev, videoUrl: URL.createObjectURL(file) } : prev
      );
    }
    e.target.value = '';
  };

  const filteredList = profiles.filter((p) => {
    if (filterMode === 'visible' && p.isHidden) return false;
    if (filterMode === 'hidden' && !p.isHidden) return false;
    if (filterMode === 'Female Escort' && getPrimaryCategory(p) !== 'Female Escort') return false;
    if (filterMode === 'Gay' && getPrimaryCategory(p) !== 'Gay') return false;
    if (filterMode === 'Trans' && getPrimaryCategory(p) !== 'Trans') return false;
    if (filterMode === 'Massage Therapist' && getPrimaryCategory(p) !== 'Massage Therapist') return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        (p.headline || '').toLowerCase().includes(q) ||
        (p.bio || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  if (editingProfile) {
    return (
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#0f0f13]">
        <form onSubmit={handleSave} className="max-w-4xl mx-auto space-y-5">
          {/* Form Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:p-4 bg-[#141419] border border-white/10 rounded-2xl sticky top-0 z-10 backdrop-blur-md">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setEditingProfile(null);
                  setIsCreatingNew(false);
                }}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black text-white truncate">
                  {isCreatingNew ? 'Create New Live Profile' : `Editing ${editingProfile.name}`}
                </h3>
                <p className="text-[11px] text-neutral-400 truncate">
                  Changes sync immediately across all visitor views &amp; saved persistence.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  setEditingProfile(null);
                  setIsCreatingNew(false);
                }}
                className="flex-1 sm:flex-none px-3 py-2.5 sm:py-2 bg-white/5 hover:bg-white/10 text-neutral-300 text-xs font-bold rounded-xl cursor-pointer text-center"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 sm:flex-none px-4 py-2.5 sm:py-2 bg-[#ffce00] hover:bg-[#ebd200] text-black font-black text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer shadow-lg shadow-[#ffce00]/20"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isCreatingNew ? 'Publish Profile' : 'Save Changes'}</span>
              </button>
            </div>
          </div>

          {formError && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-bold">
              {formError}
            </div>
          )}

          {/* Section 1: Core Info & Category */}
          <div className="p-5 bg-[#141419] border border-white/10 rounded-2xl space-y-4">
            <h4 className="text-xs font-black uppercase tracking-wider text-[#ffce00]">
              Identity, Category &amp; Availability
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">Display Name *</label>
                <input
                  type="text"
                  value={editingProfile.name}
                  onChange={(e) => setEditingProfile({ ...editingProfile, name: e.target.value })}
                  placeholder="e.g. Valentina"
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#ffce00]"
                  required
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">Age (18-99)</label>
                <input
                  type="number"
                  min={18}
                  max={99}
                  value={editingProfile.age}
                  onChange={(e) => setEditingProfile({ ...editingProfile, age: Number(e.target.value) })}
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#ffce00]"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">Primary Category</label>
                <select
                  value={primaryCat}
                  onChange={(e) => setPrimaryCat(e.target.value as PrimaryCategory)}
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white font-bold focus:outline-none focus:border-[#ffce00]"
                >
                  <option value="Female Escort">Female Escort</option>
                  <option value="Gay">Gay</option>
                  <option value="Trans">Trans</option>
                  <option value="Massage Therapist">Massage Therapist</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">Live Availability</label>
                <select
                  value={editingProfile.availabilityStatus || 'available'}
                  onChange={(e) =>
                    setEditingProfile({
                      ...editingProfile,
                      availabilityStatus: e.target.value as AvailabilityStatus,
                    })
                  }
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white font-bold focus:outline-none focus:border-[#ffce00]"
                >
                  <option value="available">Available / Online</option>
                  <option value="in_session">In Session</option>
                  <option value="offline">Offline / Away</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">Distance Label</label>
                <input
                  type="text"
                  value={editingProfile.distance}
                  onChange={(e) => setEditingProfile({ ...editingProfile, distance: e.target.value })}
                  placeholder="e.g. 0.8 km away"
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#ffce00]"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">City / Area</label>
                <input
                  type="text"
                  value={editingProfile.locationCity}
                  onChange={(e) => setEditingProfile({ ...editingProfile, locationCity: e.target.value })}
                  placeholder="e.g. Midtown"
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#ffce00]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">Headline</label>
                <input
                  type="text"
                  value={editingProfile.headline}
                  onChange={(e) => setEditingProfile({ ...editingProfile, headline: e.target.value })}
                  placeholder="Short bold tagline..."
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#ffce00]"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">Rates Summary</label>
                <input
                  type="text"
                  value={editingProfile.rates || ''}
                  onChange={(e) => setEditingProfile({ ...editingProfile, rates: e.target.value })}
                  placeholder="e.g. $250/hr incall · $350/hr outcall"
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#ffce00]"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-neutral-400 block mb-1">Profile Bio / Description</label>
              <textarea
                rows={4}
                value={editingProfile.bio}
                onChange={(e) => setEditingProfile({ ...editingProfile, bio: e.target.value })}
                placeholder="Write compelling profile bio..."
                className="w-full bg-black/50 border border-white/10 rounded-xl p-3 text-xs text-white focus:outline-none focus:border-[#ffce00] resize-y"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">
                  Member Since (2023+)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={editingProfile.memberSince ?? resolveMemberSince(editingProfile)}
                    onChange={(e) =>
                      setEditingProfile({ ...editingProfile, memberSince: e.target.value })
                    }
                    placeholder="e.g. Mar 2024"
                    className="flex-1 bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#ffce00]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setEditingProfile({
                        ...editingProfile,
                        memberSince: randomizeMemberSince(),
                      })
                    }
                    className="px-2.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-[11px] font-bold text-[#ffce00] flex items-center gap-1 cursor-pointer shrink-0"
                    title="Assign random month/year starting from 2023"
                  >
                    <Dices className="w-3.5 h-3.5" />
                    <span>Randomize</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-emerald-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isProfilePhotoVerified(editingProfile)}
                  onChange={(e) =>
                    setEditingProfile({
                      ...editingProfile,
                      isPhotoVerified: e.target.checked,
                      isIdVerified: e.target.checked,
                    })
                  }
                  className="accent-emerald-400 w-4 h-4 rounded"
                />
                <span>Display &ldquo;Photo Verified&rdquo; Badge</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-bold text-[#ffce00] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isProfileVip(editingProfile)}
                  onChange={(e) =>
                    setEditingProfile({ ...editingProfile, isVip: e.target.checked })
                  }
                  className="accent-[#ffce00] w-4 h-4 rounded"
                />
                <span>Display &ldquo;VIP&rdquo; Badge</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-bold text-purple-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isProfileFeatured(editingProfile)}
                  onChange={(e) =>
                    setEditingProfile({ ...editingProfile, isFeatured: e.target.checked })
                  }
                  className="accent-purple-400 w-4 h-4 rounded"
                />
                <span>Display &ldquo;Featured&rdquo; Badge</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-bold text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editingProfile.isHidden)}
                  onChange={(e) => setEditingProfile({ ...editingProfile, isHidden: e.target.checked })}
                  className="accent-[#ffce00] w-4 h-4 rounded"
                />
                <span>Hide / Archive from public views</span>
              </label>
            </div>
          </div>

          {/* Section 2: Media & Gallery */}
          <div className="p-5 bg-[#141419] border border-white/10 rounded-2xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h4 className="text-xs font-black uppercase tracking-wider text-[#ffce00] flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4" />
                <span>Photo Gallery &amp; Video ({editingProfile.album.length} photos)</span>
              </h4>

              <div className="flex items-center gap-2">
                <input
                  ref={photoUploadRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleUploadGalleryPhotos}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => photoUploadRef.current?.click()}
                  className="px-3 py-1.5 bg-[#ffce00] hover:bg-[#ebd200] text-black font-black text-xs rounded-xl flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Photos</span>
                </button>
              </div>
            </div>

            {/* Add Photo URL */}
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={newPhotoUrlInput}
                onChange={(e) => setNewPhotoUrlInput(e.target.value)}
                placeholder="Or paste an image URL (https://...) and click Add"
                className="flex-1 min-w-0 bg-black/50 border border-white/10 rounded-xl px-3 py-2.5 sm:py-2 text-xs text-white focus:outline-none focus:border-[#ffce00]"
              />
              <button
                type="button"
                onClick={handleAddPhotoUrl}
                disabled={!newPhotoUrlInput.trim()}
                className="px-3.5 py-2.5 sm:py-2 bg-white/10 hover:bg-white/15 disabled:opacity-40 text-white font-bold text-xs rounded-xl cursor-pointer shrink-0"
              >
                + Add URL
              </button>
            </div>

            {/* Gallery Thumbnails Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3">
              {editingProfile.album.map((url, idx) => {
                const isMain = url === editingProfile.image;
                return (
                  <div
                    key={`${url.slice(0, 40)}-${idx}`}
                    className={`rounded-xl overflow-hidden border bg-black/50 flex flex-col ${
                      isMain ? 'border-[#ffce00] ring-1 ring-[#ffce00]/40' : 'border-white/10'
                    }`}
                  >
                    <div className="relative aspect-square bg-neutral-900">
                      <img
                        src={url}
                        alt={`Gallery ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      {isMain && (
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#ffce00] text-black text-[9px] font-black uppercase">
                          Main
                        </span>
                      )}
                    </div>
                    <div className="p-1.5 flex items-center justify-between gap-1 bg-black/60">
                      <button
                        type="button"
                        onClick={() => handleMovePhoto(idx, -1)}
                        disabled={idx === 0}
                        className="p-1 text-neutral-400 hover:text-white disabled:opacity-30 cursor-pointer"
                        title="Move left"
                      >
                        <ArrowLeft className="w-3 h-3" />
                      </button>
                      {!isMain && (
                        <button
                          type="button"
                          onClick={() => handleSetMainPhoto(url)}
                          className="px-1.5 py-0.5 text-[9px] font-bold bg-white/10 hover:bg-[#ffce00] hover:text-black text-neutral-200 rounded cursor-pointer"
                        >
                          Primary
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleMovePhoto(idx, 1)}
                        disabled={idx === editingProfile.album.length - 1}
                        className="p-1 text-neutral-400 hover:text-white disabled:opacity-30 cursor-pointer"
                        title="Move right"
                      >
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(idx)}
                        className="p-1 text-neutral-400 hover:text-red-400 cursor-pointer"
                        title="Remove photo"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Video Clip Configuration */}
            <div className="pt-3 border-t border-white/10 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-neutral-300 flex items-center gap-1.5">
                  <Video className="w-3.5 h-3.5 text-[#ffce00] shrink-0" />
                  <span>Profile Video Clip (URL or Device Upload)</span>
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    ref={videoUploadRef}
                    type="file"
                    accept="video/*"
                    onChange={handleUploadVideoFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => videoUploadRef.current?.click()}
                    className="px-3 py-1.5 bg-white/10 hover:bg-white/15 text-white text-[11px] font-bold rounded-lg cursor-pointer"
                  >
                    Upload Video File
                  </button>
                  {editingProfile.videoUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditingProfile({
                          ...editingProfile,
                          videoUrl: undefined,
                          videoDuration: undefined,
                        })
                      }
                      className="px-2.5 py-1.5 bg-red-500/20 text-red-300 text-[11px] font-bold rounded-lg cursor-pointer"
                    >
                      Remove Video
                    </button>
                  )}
                </div>
              </div>
              <input
                type="text"
                value={editingProfile.videoUrl || ''}
                onChange={(e) =>
                  setEditingProfile({ ...editingProfile, videoUrl: e.target.value || undefined })
                }
                placeholder="Paste video URL (.mp4) or upload above..."
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#ffce00]"
              />
            </div>
          </div>

          {/* Section 3: Stats, Services & Tags */}
          <div className="p-5 bg-[#141419] border border-white/10 rounded-2xl space-y-4">
            <h4 className="text-xs font-black uppercase tracking-wider text-[#ffce00]">
              Stats, Services &amp; Tags
            </h4>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">Height</label>
                <input
                  type="text"
                  value={editingProfile.height}
                  onChange={(e) => setEditingProfile({ ...editingProfile, height: e.target.value })}
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">Weight</label>
                <input
                  type="text"
                  value={editingProfile.weight}
                  onChange={(e) => setEditingProfile({ ...editingProfile, weight: e.target.value })}
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">Body Type</label>
                <input
                  type="text"
                  value={editingProfile.bodyType}
                  onChange={(e) => setEditingProfile({ ...editingProfile, bodyType: e.target.value })}
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">Position</label>
                <input
                  type="text"
                  value={editingProfile.position}
                  onChange={(e) => setEditingProfile({ ...editingProfile, position: e.target.value })}
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">Ethnicity</label>
                <input
                  type="text"
                  value={editingProfile.ethnicity}
                  onChange={(e) => setEditingProfile({ ...editingProfile, ethnicity: e.target.value })}
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">Relationship</label>
                <input
                  type="text"
                  value={editingProfile.relationshipStatus}
                  onChange={(e) =>
                    setEditingProfile({ ...editingProfile, relationshipStatus: e.target.value })
                  }
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">
                  Extra Tribes (comma separated)
                </label>
                <input
                  type="text"
                  value={extraTribesText}
                  onChange={(e) => setExtraTribesText(e.target.value)}
                  placeholder="Discreet, Jock, Daddy..."
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">
                  Looking For (comma separated)
                </label>
                <input
                  type="text"
                  value={lookingForText}
                  onChange={(e) => setLookingForText(e.target.value)}
                  placeholder="Dates, Chat, Right Now..."
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">
                  Services Offered (comma separated)
                </label>
                <input
                  type="text"
                  value={servicesText}
                  onChange={(e) => setServicesText(e.target.value)}
                  placeholder="Incall, Outcall, Deep Tissue, Dinner Dates..."
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">
                  Spoken Languages (comma separated)
                </label>
                <input
                  type="text"
                  value={languagesText}
                  onChange={(e) => setLanguagesText(e.target.value)}
                  placeholder="English, Spanish..."
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-neutral-400 block mb-1">
                I Am Into Tags (comma separated)
              </label>
              <input
                type="text"
                value={intoTagsText}
                onChange={(e) => setIntoTagsText(e.target.value)}
                placeholder="Travel, Luxury Dining, Fitness..."
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#0f0f13]">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header Bar */}
        <div className="p-4 bg-[#141419] border border-white/10 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#ffce00]" />
              <span>Live Profile &amp; Media Manager ({profiles.length})</span>
            </h3>
            <p className="text-xs text-neutral-400 mt-0.5">
              Add new profiles, edit bios &amp; rates, upload or reorder gallery photos/videos, and toggle visibility or availability live.
            </p>
          </div>

          <button
            type="button"
            onClick={() => openEditor(createEmptyProfile(), true)}
            className="px-4 py-2.5 min-h-[42px] bg-[#ffce00] hover:bg-[#ebd200] text-black font-black text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-lg shadow-[#ffce00]/20 cursor-pointer shrink-0 w-full md:w-fit"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Profile</span>
          </button>
        </div>

        {saveToast && (
          <div className="p-3 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-emerald-300 text-xs font-bold flex items-center gap-2">
            <Check className="w-4 h-4" />
            <span>{saveToast}</span>
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {[
              { id: 'all', label: `All (${profiles.length})` },
              { id: 'visible', label: `Visible (${profiles.filter((p) => !p.isHidden).length})` },
              { id: 'hidden', label: `Hidden (${profiles.filter((p) => p.isHidden).length})` },
              { id: 'Female Escort', label: 'Female Escorts' },
              { id: 'Gay', label: 'Gay' },
              { id: 'Massage Therapist', label: 'Massage' },
              { id: 'Trans', label: 'Trans' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id as typeof filterMode)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  filterMode === tab.id
                    ? 'bg-[#ffce00] text-black font-black'
                    : 'bg-white/5 text-neutral-300 hover:bg-white/10'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search profiles..."
              className="w-full bg-black/50 border border-white/10 rounded-xl pl-8 pr-3 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
            />
          </div>
        </div>

        {/* Profile Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredList.map((p) => {
            const rawStatus =
              (p.availabilityStatus as string) || providerStatuses[p.id] || (p.isOnline ? 'available' : 'offline');
            const status: AvailabilityStatus =
              rawStatus === 'in_session'
                ? 'in_session'
                : rawStatus === 'offline' || rawStatus === 'away'
                ? 'offline'
                : 'available';
            const cat = getPrimaryCategory(p);

            return (
              <div
                key={p.id}
                className={`p-4 rounded-2xl border bg-[#141419] flex flex-col justify-between gap-3 transition-all ${
                  p.isHidden ? 'border-white/5 opacity-65' : 'border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="relative shrink-0">
                    <img
                      src={p.image}
                      alt={p.name}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-2xl object-cover border border-white/10"
                    />
                    <span
                      className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-[#141419] ${
                        status === 'available'
                          ? 'bg-emerald-400'
                          : status === 'in_session'
                          ? 'bg-amber-400'
                          : 'bg-neutral-500'
                      }`}
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <h4 className="font-extrabold text-sm text-white truncate">
                          {p.name}, {p.age}
                        </h4>
                        {p.isIdVerified !== false && <IdVerifiedBadge variant="icon" />}
                      </div>
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-white/10 text-neutral-200 shrink-0">
                        {cat === 'Massage Therapist' ? 'Massage' : cat}
                      </span>
                    </div>
                    <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                      {p.headline || 'No headline'}
                    </p>
                    <div className="flex items-center gap-2 mt-1.5 text-[10px] text-neutral-400">
                      <span>{p.album?.length || 1} photos</span>
                      {p.videoUrl && (
                        <>
                          <span>·</span>
                          <span className="text-[#ffce00] font-bold">Has Video</span>
                        </>
                      )}
                      {p.isHidden && (
                        <>
                          <span>·</span>
                          <span className="text-red-400 font-bold">Hidden</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Live Availability Pills */}
                <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-white/5">
                  <button
                    type="button"
                    onClick={() => onSetAvailability(p.id, 'available')}
                    className={`py-1.5 rounded-lg text-[10px] font-bold cursor-pointer transition-colors ${
                      status === 'available'
                        ? 'bg-emerald-500 text-black font-black'
                        : 'bg-white/5 text-neutral-400 hover:text-white'
                    }`}
                  >
                    Available
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetAvailability(p.id, 'in_session')}
                    className={`py-1.5 rounded-lg text-[10px] font-bold cursor-pointer transition-colors ${
                      status === 'in_session'
                        ? 'bg-amber-400 text-black font-black'
                        : 'bg-white/5 text-neutral-400 hover:text-white'
                    }`}
                  >
                    In Session
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetAvailability(p.id, 'offline')}
                    className={`py-1.5 rounded-lg text-[10px] font-bold cursor-pointer transition-colors ${
                      status === 'offline'
                        ? 'bg-neutral-600 text-white font-black'
                        : 'bg-white/5 text-neutral-400 hover:text-white'
                    }`}
                  >
                    Offline
                  </button>
                </div>

                {/* Direct Profile Link */}
                <div className="p-2.5 bg-black/50 border border-white/10 rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-bold text-neutral-400">Direct Profile Link</span>
                    <a
                      href={`/?profile=${p.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#ffce00] hover:underline font-bold flex items-center gap-1"
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={`${window.location.origin}/?profile=${p.id}`}
                      className="w-full bg-black/60 border border-white/10 rounded-lg px-2 py-1 text-[11px] font-mono text-amber-300 select-all"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const link = `${window.location.origin}/?profile=${p.id}`;
                        if (navigator?.clipboard) {
                          void navigator.clipboard.writeText(link).then(() => {
                            showSuccessToast(`Copied direct link for ${p.name}`);
                          });
                        }
                      }}
                      className="px-2.5 py-1 bg-white/10 hover:bg-white/15 text-white font-bold text-[11px] rounded-lg cursor-pointer shrink-0"
                    >
                      Copy
                    </button>
                  </div>
                </div>

                {/* Action Row */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditor(p, false)}
                    className="flex-1 py-2 px-3 bg-[#ffce00]/15 hover:bg-[#ffce00]/25 text-[#ffce00] border border-[#ffce00]/30 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit &amp; Media</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const nextHidden = !p.isHidden;
                      onSaveProfile({
                        ...p,
                        isHidden: nextHidden,
                        updatedAt: Date.now(),
                      });
                      showSuccessToast(
                        nextHidden
                          ? `Hidden ${p.name} from live display`
                          : `${p.name} is now visible on live display`
                      );
                    }}
                    className="p-2 bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white rounded-xl border border-white/10 cursor-pointer"
                    title={p.isHidden ? 'Unhide profile' : 'Hide / Archive profile'}
                  >
                    {p.isHidden ? <Eye className="w-4 h-4 text-emerald-400" /> : <EyeOff className="w-4 h-4" />}
                  </button>

                  {confirmDeleteId === p.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteProfile(p.id);
                          setConfirmDeleteId(null);
                          showSuccessToast(`Removed ${p.name}`);
                        }}
                        className="px-2.5 py-2 bg-red-600 hover:bg-red-500 text-white text-[10px] font-black rounded-xl cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="p-2 bg-white/5 text-neutral-300 rounded-xl cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(p.id)}
                      className="p-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-xl border border-red-500/20 cursor-pointer"
                      title="Delete profile"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
