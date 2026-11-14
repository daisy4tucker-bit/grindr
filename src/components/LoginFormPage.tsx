import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  ArrowLeft,
  AlertCircle,
  Check,
  MapPin,
  Home,
  Compass,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import { GrindrLogo } from './GrindrLogo';
import { InfoModalType } from './InfoModal';

type AuthStepMode = 'chooser' | 'email' | 'create' | 'facebook' | 'google' | 'apple';

export interface ExactCoordsPayload {
  lat: number;
  lng: number;
  accuracy?: number;
}

interface PendingLoginData {
  name: string;
  emailOrPhone: string;
  password?: string;
  authMethod: 'email' | 'phone';
  provider: string;
  rememberMe?: boolean;
}

interface LoginFormPageProps {
  onLoginSuccess: (userData: {
    name: string;
    emailOrPhone: string;
    password?: string;
    authMethod: 'email' | 'phone';
    provider: string;
    rememberMe?: boolean;
    locationCity?: string;
    coords?: ExactCoordsPayload;
    locationStatus?: 'granted' | 'denied' | 'unavailable';
  }) => void;
  onBackToHome: () => void;
  onOpenInfo?: (type: InfoModalType) => void;
}

const FacebookIcon: React.FC = () => (
  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="11" fill="#1877F2" />
    <path
      d="M15.12 12.74l.38-2.46h-2.36V8.68c0-.67.33-1.33 1.39-1.33h1.07V5.25s-.98-.17-1.91-.17c-1.95 0-3.22 1.18-3.22 3.32v1.88H8.31v2.46h2.16v5.96c.43.07.88.1 1.33.1.45 0 .9-.03 1.33-.1v-5.96h1.99z"
      fill="#ffffff"
    />
  </svg>
);

const GoogleIcon: React.FC = () => (
  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

const AppleIcon: React.FC = () => (
  <svg className="w-5 h-5 shrink-0 fill-white" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
  </svg>
);

export const LoginFormPage: React.FC<LoginFormPageProps> = ({
  onLoginSuccess,
  onBackToHome,
  onOpenInfo,
}) => {
  const [stepMode, setStepMode] = useState<AuthStepMode>('chooser');
  const [authMethod, setAuthMethod] = useState<'email' | 'phone'>('email');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [emailOrPhone, setEmailOrPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [userCoords, setUserCoords] = useState<ExactCoordsPayload | undefined>(undefined);
  const [locationEnabled, setLocationEnabled] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [locationGateActive, setLocationGateActive] = useState(false);
  const [locationPhase, setLocationPhase] = useState<
    'requesting' | 'denied' | 'unavailable' | 'verified'
  >('requesting');
  const [locationError, setLocationError] = useState<string | null>(null);
  const [pendingLogin, setPendingLogin] = useState<PendingLoginData | null>(null);

  const openStep = (next: AuthStepMode) => {
    setFormError(null);
    setResetNotice(null);
    setLocationGateActive(false);
    setLocationError(null);
    setPendingLogin(null);
    setStepMode(next);
  };

  const requestRadarCoords = () => {
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setUserCoords({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy),
          });
          setLocationEnabled(true);
        },
        () => {
          setLocationEnabled(false);
        },
        { timeout: 12000, enableHighAccuracy: true, maximumAge: 0 }
      );
    }
  };

  const promptExactLocation = (payload: PendingLoginData) => {
    setLocationGateActive(true);
    setLocationPhase('requesting');
    setLocationError(null);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationPhase('unavailable');
      setLocationError('Geolocation is not supported by your browser.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const exactCoords: ExactCoordsPayload = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
        };
        setUserCoords(exactCoords);
        setLocationEnabled(true);
        setLocationPhase('verified');
        setLocationError(null);
        setIsSubmitting(true);
        setTimeout(() => {
          setIsSubmitting(false);
          onLoginSuccess({
            ...payload,
            coords: exactCoords,
            locationStatus: 'granted',
          });
        }, 260);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setLocationPhase('denied');
          setLocationError(
            'Location permission is required to verify nearby radar. Please tap Allow in your browser address bar or site settings, then click "Allow Exact Location".'
          );
        } else {
          setLocationPhase('unavailable');
          setLocationError(
            'Unable to lock onto your exact GPS coordinates. Please click "Allow Exact Location" to try again.'
          );
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!emailOrPhone.trim()) {
      setFormError(
        authMethod === 'phone'
          ? 'Please enter your phone number.'
          : 'Please enter your email address.'
      );
      return;
    }

    const isSocial = stepMode === 'facebook' || stepMode === 'google' || stepMode === 'apple';
    if (!isSocial && (!password.trim() || password.length < 6)) {
      setFormError('Password must be at least 6 characters.');
      return;
    }
    if (isSocial && password.trim() && password.length < 4) {
      setFormError('Password must be at least 4 characters.');
      return;
    }

    const derivedName =
      displayNameInput.trim() ||
      (emailOrPhone.includes('@')
        ? emailOrPhone.split('@')[0].replace(/[._]/g, ' ')
        : 'Member');

    const resolvedProvider =
      stepMode === 'google'
        ? 'Google'
        : stepMode === 'facebook'
        ? 'Facebook'
        : stepMode === 'apple'
        ? 'Apple'
        : stepMode === 'create'
        ? (authMethod === 'phone' ? 'Phone (Sign Up)' : 'Email (Sign Up)')
        : (authMethod === 'phone' ? 'Phone' : 'Email');

    const payload: PendingLoginData = {
      name: derivedName || 'Member',
      emailOrPhone: emailOrPhone.trim(),
      password: password || undefined,
      authMethod: stepMode === 'email' || stepMode === 'create' ? authMethod : 'email',
      provider: resolvedProvider,
      rememberMe,
    };

    if (userCoords && locationEnabled) {
      setIsSubmitting(true);
      setTimeout(() => {
        setIsSubmitting(false);
        onLoginSuccess({
          ...payload,
          coords: userCoords,
          locationStatus: 'granted',
        });
      }, 200);
      return;
    }

    setPendingLogin(payload);
    promptExactLocation(payload);
  };

  const providerLabel =
    stepMode === 'facebook'
      ? 'Facebook'
      : stepMode === 'google'
      ? 'Google'
      : stepMode === 'apple'
      ? 'Apple'
      : stepMode === 'create'
      ? 'Create Account'
      : 'Email';

  return (
    <div className="min-h-[100dvh] w-full bg-[#13181a] text-white flex flex-col items-center justify-between relative overflow-hidden select-none px-5 py-7 sm:py-10">
      {/* Atmospheric Soft-Focus Backdrop Matching Screenshot */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute inset-0 bg-gradient-to-b from-[#1a2224] via-[#13181a] to-[#0d1113]" />
        <div className="absolute -top-16 left-1/4 w-[380px] h-[380px] rounded-full bg-[#8b6b43]/35 blur-[95px]" />
        <div className="absolute top-1/4 -left-16 w-[320px] h-[420px] rounded-full bg-[#4b5b53]/30 blur-[90px]" />
        <div className="absolute top-1/3 right-0 w-[340px] h-[440px] rounded-full bg-[#74563a]/30 blur-[100px]" />
        <div className="absolute bottom-0 left-1/3 w-[360px] h-[280px] rounded-full bg-[#5a4e36]/25 blur-[95px]" />
        <div className="absolute inset-0 bg-black/35 backdrop-blur-2xl" />
      </div>

      {/* Top Navigation Bar with Obvious Home Button (Mobile & Laptop) */}
      <div className="relative z-20 w-full max-w-5xl mx-auto flex items-center justify-between">
        <button
          type="button"
          onClick={onBackToHome}
          className="inline-flex items-center gap-2 px-4 py-2 min-h-[42px] rounded-full bg-white/15 hover:bg-[#ffce00] hover:text-black text-white font-bold text-xs sm:text-sm border border-white/30 backdrop-blur-md shadow-lg transition-all active:scale-95 cursor-pointer"
          aria-label="Back to Home"
        >
          <Home className="w-4 h-4 shrink-0" />
          <span>Home</span>
        </button>
      </div>

      {/* Top Brand Bar */}
      <header className="relative z-10 flex flex-col items-center pt-3 sm:pt-4">
        <div className="flex items-center gap-2">
          <GrindrLogo iconOnly size={22} color="#ffce00" />
          <span className="text-xl sm:text-2xl font-extrabold tracking-tight text-white leading-none">
            Grindr
          </span>
          <span className="px-2 py-0.5 rounded-full bg-[#ffce00] text-black text-[10px] font-black leading-none tracking-tight">
            beta
          </span>
        </div>

        <h1 className="mt-4 sm:mt-5 text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
          Grindr
        </h1>
      </header>

      {/* Center Auth Stack */}
      <main className="relative z-10 w-full max-w-[360px] my-auto py-6 flex flex-col items-center">
        {stepMode === 'chooser' ? (
          <div className="w-full flex flex-col items-center">
            <div className="w-full space-y-3.5">
              {/* Primary Yellow Pill CTA */}
              <button
                type="button"
                onClick={() => openStep('email')}
                className="w-full h-12 rounded-full bg-[#ffce00] hover:bg-[#f2c300] active:scale-[0.99] text-[#18181b] font-semibold text-sm tracking-tight transition-all shadow-lg shadow-black/25 cursor-pointer flex items-center justify-center"
              >
                Sign In With Email
              </button>

              {/* Facebook Pill */}
              <button
                type="button"
                onClick={() => openStep('facebook')}
                className="w-full h-12 rounded-full bg-[#2c3639]/85 hover:bg-[#364246] active:scale-[0.99] border border-white/45 text-white font-semibold text-sm tracking-tight transition-all cursor-pointer flex items-center justify-center gap-2.5"
              >
                <FacebookIcon />
                <span>Log In With Facebook</span>
              </button>

              {/* Google Pill */}
              <button
                type="button"
                onClick={() => openStep('google')}
                className="w-full h-12 rounded-full bg-[#2c3639]/85 hover:bg-[#364246] active:scale-[0.99] border border-white/45 text-white font-semibold text-sm tracking-tight transition-all cursor-pointer flex items-center justify-center gap-2.5"
              >
                <GoogleIcon />
                <span>Log In With Google</span>
              </button>

              {/* Apple Pill */}
              <button
                type="button"
                onClick={() => openStep('apple')}
                className="w-full h-12 rounded-full bg-[#2c3639]/85 hover:bg-[#364246] active:scale-[0.99] border border-white/45 text-white font-semibold text-sm tracking-tight transition-all cursor-pointer flex items-center justify-center gap-2.5"
              >
                <AppleIcon />
                <span>Log In With Apple</span>
              </button>
            </div>

            {/* Create Account Link */}
            <button
              type="button"
              onClick={() => openStep('create')}
              className="mt-6 py-1.5 px-4 text-[#ffce00] hover:underline font-bold text-sm tracking-tight cursor-pointer"
            >
              Create Account
            </button>

            {/* Legal Disclaimer */}
            <p className="mt-6 text-center text-xs text-neutral-200/95 leading-relaxed max-w-[310px]">
              By logging in, you continue to agree to our{' '}
              <button
                type="button"
                onClick={() => onOpenInfo?.('terms')}
                className="text-[#ffce00] underline underline-offset-2 font-medium hover:opacity-80 cursor-pointer"
              >
                Terms
              </button>
              . Learn how we process your data in our{' '}
              <button
                type="button"
                onClick={() => onOpenInfo?.('privacy')}
                className="text-[#ffce00] underline underline-offset-2 font-medium hover:opacity-80 cursor-pointer"
              >
                Privacy Policy
              </button>{' '}
              and{' '}
              <button
                type="button"
                onClick={() => onOpenInfo?.('privacy')}
                className="text-[#ffce00] underline underline-offset-2 font-medium hover:opacity-80 cursor-pointer"
              >
                Cookie Policy
              </button>
              . You must be at least 18 years old to enter.
            </p>
          </div>
        ) : locationGateActive && pendingLogin ? (
          /* Post-Sign-In Exact Location Verification Card */
          <div className="w-full bg-[#1a2023]/90 border border-white/20 rounded-3xl p-5 sm:p-6 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between mb-4">
              <button
                type="button"
                onClick={() => {
                  setLocationGateActive(false);
                  setLocationError(null);
                }}
                className="flex items-center gap-1.5 text-xs font-bold text-neutral-300 hover:text-white py-1 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 text-[#ffce00]" />
                <span>Back</span>
              </button>

              <span className="text-[11px] font-black tracking-wider uppercase text-[#ffce00]">
                Radar Verification
              </span>
            </div>

            <div className="flex flex-col items-center text-center">
              <div className="relative my-3">
                <div className="w-16 h-16 rounded-2xl bg-[#ffce00]/15 border border-[#ffce00]/35 flex items-center justify-center text-[#ffce00] shadow-lg shadow-[#ffce00]/20">
                  {locationPhase === 'verified' ? (
                    <Check className="w-8 h-8 text-emerald-400" />
                  ) : (
                    <MapPin className="w-8 h-8 animate-bounce" />
                  )}
                </div>
                {locationPhase === 'requesting' && (
                  <div className="absolute inset-0 rounded-2xl border-2 border-[#ffce00]/35 animate-ping pointer-events-none" />
                )}
              </div>

              <h2 className="text-xl font-black text-white tracking-tight mt-1">
                {locationPhase === 'verified'
                  ? 'Location Verified'
                  : 'Allow Location Access'}
              </h2>

              <p className="text-xs text-neutral-300 mt-1.5 leading-relaxed max-w-[290px]">
                {locationPhase === 'verified'
                  ? 'Exact radar coordinates confirmed. Entering Grindr Web...'
                  : 'Tap Allow in your browser prompt to share your exact location and finish signing in.'}
              </p>

              {locationPhase === 'requesting' && (
                <div className="mt-4 w-full p-3 bg-white/5 border border-white/10 rounded-2xl text-xs text-neutral-200 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 text-[#ffce00] animate-spin shrink-0" />
                  <span>Waiting for browser location permission...</span>
                </div>
              )}

              {locationPhase === 'verified' && userCoords && (
                <div className="mt-4 w-full p-3 bg-emerald-950/50 border border-emerald-500/35 rounded-2xl text-xs text-emerald-200 flex items-center justify-center gap-2">
                  <Compass className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    Coordinates locked ({userCoords.lat.toFixed(4)}, {userCoords.lng.toFixed(4)})
                    {typeof userCoords.accuracy === 'number' ? ` · ±${userCoords.accuracy}m` : ''}
                  </span>
                </div>
              )}

              {locationError && (
                <div className="mt-4 w-full p-3 bg-rose-950/60 border border-rose-500/40 text-rose-200 rounded-2xl text-xs flex items-start gap-2 text-left">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  <span>{locationError}</span>
                </div>
              )}

              <div className="w-full space-y-2.5 mt-5">
                {locationPhase !== 'verified' && (
                  <button
                    type="button"
                    onClick={() => promptExactLocation(pendingLogin)}
                    className="w-full h-12 rounded-full bg-[#ffce00] hover:bg-[#f2c300] active:scale-[0.99] text-[#18181b] font-bold text-sm transition-all shadow-lg shadow-black/30 cursor-pointer flex items-center justify-center gap-2"
                  >
                    <MapPin className="w-4 h-4" />
                    <span>
                      {locationPhase === 'requesting'
                        ? 'Prompt Location Again'
                        : 'Allow Exact Location'}
                    </span>
                  </button>
                )}

                {(locationPhase === 'denied' || locationPhase === 'unavailable') && (
                  <button
                    type="button"
                    onClick={() =>
                      onLoginSuccess({
                        ...pendingLogin,
                        locationStatus: locationPhase,
                      })
                    }
                    className="w-full py-2 text-[11px] font-semibold text-neutral-400 hover:text-white transition-colors cursor-pointer"
                  >
                    Continue without exact GPS
                  </button>
                )}
              </div>

              <div className="mt-5 pt-3.5 w-full border-t border-white/10 flex items-center justify-center gap-2 text-[11px] text-neutral-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>High-accuracy radar verification</span>
              </div>
            </div>
          </div>
        ) : (
          /* Credential / Provider Form Card */
          <div className="w-full bg-[#1a2023]/90 border border-white/20 rounded-3xl p-5 sm:p-6 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between mb-4">
              <button
                type="button"
                onClick={() => openStep('chooser')}
                className="flex items-center gap-1.5 text-xs font-bold text-neutral-300 hover:text-white py-1 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 text-[#ffce00]" />
                <span>Back</span>
              </button>

              <div className="flex items-center gap-2 text-xs font-bold text-white">
                {stepMode === 'facebook' && <FacebookIcon />}
                {stepMode === 'google' && <GoogleIcon />}
                {stepMode === 'apple' && <AppleIcon />}
                <span>
                  {stepMode === 'create'
                    ? 'Create Account'
                    : stepMode === 'email'
                    ? 'Sign In With Email'
                    : `Log In With ${providerLabel}`}
                </span>
              </div>
            </div>

            {(stepMode === 'email' || stepMode === 'create') && (
              <div className="grid grid-cols-2 p-1 bg-black/40 rounded-full border border-white/10 mb-4 text-xs">
                <button
                  type="button"
                  onClick={() => setAuthMethod('email')}
                  className={`py-2 rounded-full font-bold transition-colors cursor-pointer ${
                    authMethod === 'email'
                      ? 'bg-[#ffce00] text-black'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  Email
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMethod('phone')}
                  className={`py-2 rounded-full font-bold transition-colors cursor-pointer ${
                    authMethod === 'phone'
                      ? 'bg-[#ffce00] text-black'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  Phone
                </button>
              </div>
            )}

            {formError && (
              <div className="mb-3.5 p-3 bg-rose-950/60 border border-rose-500/40 text-rose-200 rounded-2xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{formError}</span>
              </div>
            )}

            {resetNotice && (
              <div className="mb-3.5 p-3 bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 rounded-2xl text-xs flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>{resetNotice}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {stepMode === 'create' && (
                <div>
                  <label className="block text-xs font-bold text-neutral-300 mb-1">
                    Display Name
                  </label>
                  <input
                    type="text"
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    placeholder="Your profile name"
                    className="w-full bg-black/50 border border-white/15 rounded-2xl px-4 py-3 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-neutral-300 mb-1">
                  {stepMode === 'facebook'
                    ? 'Facebook Email or Phone'
                    : stepMode === 'google'
                    ? 'Google Email Address'
                    : stepMode === 'apple'
                    ? 'Apple ID Email'
                    : authMethod === 'phone'
                    ? 'Phone Number'
                    : 'Email Address'}
                </label>
                <input
                  type={authMethod === 'phone' && (stepMode === 'email' || stepMode === 'create') ? 'tel' : 'email'}
                  value={emailOrPhone}
                  onChange={(e) => setEmailOrPhone(e.target.value)}
                  placeholder={
                    authMethod === 'phone' && (stepMode === 'email' || stepMode === 'create')
                      ? '+1 (555) 000-0000'
                      : stepMode === 'google'
                      ? 'name@gmail.com'
                      : stepMode === 'apple'
                      ? 'name@icloud.com'
                      : 'name@example.com'
                  }
                  className="w-full bg-black/50 border border-white/15 rounded-2xl px-4 py-3 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
                  autoFocus
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-neutral-300">Password</label>
                  {(stepMode === 'email' || stepMode === 'create') && (
                    <button
                      type="button"
                      onClick={() => {
                        setFormError(null);
                        setResetNotice(
                          emailOrPhone.trim()
                            ? `If an account matches ${emailOrPhone.trim()}, reset instructions have been sent.`
                            : 'Enter your email or phone above first to reset your password.'
                        );
                      }}
                      className="text-[11px] text-[#ffce00] hover:underline font-semibold cursor-pointer"
                    >
                      Forgot Password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-black/50 border border-white/15 rounded-2xl pl-4 pr-11 py-3 text-sm text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
                    required={stepMode === 'email' || stepMode === 'create'}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
                <label className="flex items-center gap-2 cursor-pointer text-neutral-300">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="accent-[#ffce00] w-4 h-4 rounded"
                  />
                  <span>Keep me signed in</span>
                </label>

                <button
                  type="button"
                  onClick={requestRadarCoords}
                  className={`flex items-center gap-1 text-[11px] font-bold cursor-pointer ${
                    locationEnabled ? 'text-emerald-400' : 'text-[#ffce00] hover:underline'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{locationEnabled ? 'Location Ready' : 'Use Nearby Radar'}</span>
                </button>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-12 rounded-full bg-[#ffce00] hover:bg-[#f2c300] active:scale-[0.99] text-[#18181b] font-bold text-sm transition-all shadow-lg shadow-black/30 disabled:opacity-50 cursor-pointer flex items-center justify-center mt-1"
              >
                {isSubmitting
                  ? 'Signing In...'
                  : stepMode === 'create'
                  ? 'Create Account & Enter'
                  : stepMode === 'email'
                  ? 'Sign In'
                  : `Continue with ${providerLabel}`}
              </button>
            </form>
          </div>
        )}
      </main>

      {/* Bottom Footer Links Matching Screenshot */}
      <footer className="relative z-10 w-full max-w-[360px] flex flex-col items-center gap-5 pb-1">
        <div className="w-full grid grid-cols-3 gap-4 text-center text-xs text-neutral-200 leading-snug">
          <button
            type="button"
            onClick={() => onOpenInfo?.('guidelines')}
            className="underline underline-offset-2 hover:text-[#ffce00] transition-colors cursor-pointer"
          >
            Community Guidelines
          </button>

          <button
            type="button"
            onClick={() => onOpenInfo?.('privacy')}
            className="underline underline-offset-2 hover:text-[#ffce00] transition-colors cursor-pointer"
          >
            Consumer Health Data Privacy Policy
          </button>

          <button
            type="button"
            onClick={onBackToHome}
            className="underline underline-offset-2 hover:text-[#ffce00] transition-colors cursor-pointer"
          >
            Grindr Home
          </button>
        </div>

        <p className="text-xs text-neutral-300/90 text-center">
          Copyright Grindr LLC, 2026
        </p>
      </footer>
    </div>
  );
};
