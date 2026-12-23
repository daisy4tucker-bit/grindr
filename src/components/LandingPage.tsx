import React, { useState } from 'react';
import {
  ArrowUpRight,
  Menu,
  X,
  Globe,
  Heart,
  Download,
  Sparkles,
  MessageSquare,
} from 'lucide-react';
import { GrindrLogo } from './GrindrLogo';
import { Profile } from '../types';
import { InfoModalType } from './InfoModal';
import { ProfileCarousel } from './ProfileCarousel';
import { useTranslation } from '../utils/i18n';
import { LanguageSelector } from './LanguageSelector';

interface LandingPageProps {
  profiles: Profile[];
  onSelectProfile: (profile: Profile) => void;
  onOpenWebClient?: () => void;
  onOpenPrivateChat?: (profile?: Profile) => void;
  onOpenGetApp: () => void;
  onOpenUnlimited: () => void;
  onOpenInfo: (type: InfoModalType) => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  profiles,
  onSelectProfile,
  onOpenPrivateChat,
  onOpenGetApp,
  onOpenUnlimited,
  onOpenInfo,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { t } = useTranslation();

  const scrollToExplore = () => {
    const el = document.getElementById('explore-profiles');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-clip bg-[#0b0b0c] text-white flex flex-col lg:flex-row relative selection:bg-[#ffce00] selection:text-black">
      {/* ============================================================ */}
      {/* MOBILE TOP BAR (visible on < lg) */}
      {/* ============================================================ */}
      <header className="lg:hidden sticky top-0 z-40 bg-[#ffce00] text-black px-4 py-2.5 flex items-center justify-between gap-2 shadow-md">
        <div className="flex items-center shrink-0">
          <GrindrLogo height={24} color="#000000" />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="bg-black/90 rounded-full">
            <LanguageSelector variant="inline" align="right" />
          </div>
          <button
            type="button"
            onClick={onOpenGetApp}
            className="px-3.5 min-h-[38px] bg-black text-white text-xs font-bold rounded-full hover:bg-neutral-800 transition-transform active:scale-95 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t('Get App')}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-black hover:bg-black/10 transition-colors cursor-pointer"
            aria-label={t('Toggle Navigation')}
          >
            {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </header>

      {/* ============================================================ */}
      {/* MOBILE DRAWER OVERLAY */}
      {/* ============================================================ */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-4/5 max-w-sm h-full bg-[#ffce00] text-black p-6 flex flex-col justify-between overflow-y-auto animate-in slide-in-from-left duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="flex items-center justify-between pb-6 border-b border-black/15">
                <GrindrLogo height={30} color="#000000" />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 text-black hover:bg-black/10 rounded-full cursor-pointer"
                  aria-label={t('Close Menu')}
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              {/* Navigation Items on Mobile (No Login Option) */}
              <nav className="py-5 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    scrollToExplore();
                  }}
                  className="flex items-center gap-2.5 w-full min-h-[44px] text-left font-black text-base uppercase tracking-wider text-black cursor-pointer"
                >
                  <span className="w-2.5 h-2.5 bg-black shrink-0" />
                  <span>{t('EXPLORE PROFILES')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenInfo('about');
                  }}
                  className="flex items-center w-full min-h-[44px] text-left font-black text-base uppercase tracking-wider text-black pl-5 hover:opacity-75 cursor-pointer"
                >
                  {t('ABOUT')}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenInfo('help');
                  }}
                  className="flex items-center justify-between w-full min-h-[44px] font-black text-base uppercase tracking-wider text-black pl-5 hover:opacity-75 cursor-pointer"
                >
                  <span>{t('HELP')}</span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenInfo('advertise');
                  }}
                  className="flex items-center w-full min-h-[44px] text-left font-black text-base uppercase tracking-wider text-black pl-5 hover:opacity-75 cursor-pointer"
                >
                  {t('ADVERTISE')}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenInfo('careers');
                  }}
                  className="flex items-center w-full min-h-[44px] text-left font-black text-base uppercase tracking-wider text-black pl-5 hover:opacity-75 cursor-pointer"
                >
                  {t('CAREERS')}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenInfo('equality');
                  }}
                  className="flex items-center w-full min-h-[44px] text-left font-black text-base uppercase tracking-wider text-black pl-5 hover:opacity-75 cursor-pointer"
                >
                  {t('GRINDR FOR EQUALITY')}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenInfo('blog');
                  }}
                  className="flex items-center w-full min-h-[44px] text-left font-black text-base uppercase tracking-wider text-black pl-5 hover:opacity-75 cursor-pointer"
                >
                  {t('BLOG')}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenUnlimited();
                  }}
                  className="flex items-center w-full min-h-[44px] text-left font-black text-base uppercase tracking-wider text-black pl-5 hover:opacity-75 cursor-pointer"
                >
                  {t('UNLIMITED')}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenGetApp();
                  }}
                  className="flex items-center justify-between w-full min-h-[44px] font-black text-base uppercase tracking-wider text-black pl-5 hover:opacity-75 cursor-pointer"
                >
                  <span>{t('GET APP')}</span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenInfo('investors');
                  }}
                  className="flex items-center justify-between w-full min-h-[44px] font-black text-base uppercase tracking-wider text-black pl-5 hover:opacity-75 cursor-pointer"
                >
                  <span>{t('INVESTORS')}</span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>
              </nav>
            </div>

            <div className="pt-6 border-t border-black/15 text-xs text-black/80 space-y-3">
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-medium text-black/70">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenInfo('terms');
                  }}
                >
                  {t('Terms of Service')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenInfo('privacy');
                  }}
                >
                  {t('Privacy Policy')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenInfo('guidelines');
                  }}
                >
                  {t('Guidelines')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenInfo('contact');
                  }}
                >
                  {t('Contact')}
                </button>
              </div>
              <p className="text-[11px] font-bold text-black/90">©2026 Grindr LLC</p>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* DESKTOP SIDEBAR (No Login Option) */}
      {/* ============================================================ */}
      <aside className="hidden lg:flex w-72 xl:w-80 shrink-0 bg-[#ffce00] text-black flex-col justify-between p-8 min-h-[100dvh] sticky top-0 h-[100dvh] overflow-y-auto select-none border-r border-black/10">
        <div>
          {/* Logo & Language Selector */}
          <div className="mb-8 flex items-center justify-between gap-2">
            <GrindrLogo height={36} color="#000000" />
            <div className="bg-black/90 rounded-full">
              <LanguageSelector variant="inline" align="right" />
            </div>
          </div>

          {/* Navigation Links */}
          <nav className="space-y-4">
            <button
              type="button"
              onClick={scrollToExplore}
              className="flex items-center gap-3 w-full text-left font-black text-sm uppercase tracking-wider text-black hover:opacity-85 transition-opacity cursor-pointer"
            >
              <span className="w-2.5 h-2.5 bg-black shrink-0" />
              <span>{t('EXPLORE PROFILES')}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenInfo('about')}
              className="block w-full text-left font-black text-sm uppercase tracking-wider text-black pl-5.5 hover:opacity-75 transition-opacity cursor-pointer"
            >
              {t('ABOUT')}
            </button>

            <button
              type="button"
              onClick={() => onOpenInfo('help')}
              className="flex items-center justify-between w-full font-black text-sm uppercase tracking-wider text-black pl-5.5 pr-2 hover:opacity-75 transition-opacity cursor-pointer"
            >
              <span>{t('HELP')}</span>
              <ArrowUpRight className="w-4 h-4 text-black shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onOpenInfo('advertise')}
              className="block w-full text-left font-black text-sm uppercase tracking-wider text-black pl-5.5 hover:opacity-75 transition-opacity cursor-pointer"
            >
              {t('ADVERTISE')}
            </button>

            <button
              type="button"
              onClick={() => onOpenInfo('careers')}
              className="block w-full text-left font-black text-sm uppercase tracking-wider text-black pl-5.5 hover:opacity-75 transition-opacity cursor-pointer"
            >
              {t('CAREERS')}
            </button>

            <button
              type="button"
              onClick={() => onOpenInfo('equality')}
              className="block w-full text-left font-black text-sm uppercase tracking-wider text-black pl-5.5 hover:opacity-75 transition-opacity cursor-pointer"
            >
              {t('GRINDR FOR EQUALITY')}
            </button>

            <button
              type="button"
              onClick={() => onOpenInfo('blog')}
              className="block w-full text-left font-black text-sm uppercase tracking-wider text-black pl-5.5 hover:opacity-75 transition-opacity cursor-pointer"
            >
              {t('BLOG')}
            </button>

            <button
              type="button"
              onClick={onOpenUnlimited}
              className="block w-full text-left font-black text-sm uppercase tracking-wider text-black pl-5.5 hover:opacity-75 transition-opacity cursor-pointer"
            >
              {t('UNLIMITED')}
            </button>

            <button
              type="button"
              onClick={onOpenGetApp}
              className="flex items-center justify-between w-full font-black text-sm uppercase tracking-wider text-black pl-5.5 pr-2 hover:opacity-75 transition-opacity cursor-pointer"
            >
              <span>{t('GET APP')}</span>
              <ArrowUpRight className="w-4 h-4 text-black shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onOpenInfo('investors')}
              className="flex items-center justify-between w-full font-black text-sm uppercase tracking-wider text-black pl-5.5 pr-2 hover:opacity-75 transition-opacity cursor-pointer"
            >
              <span>{t('INVESTORS')}</span>
              <ArrowUpRight className="w-4 h-4 text-black shrink-0" />
            </button>
          </nav>
        </div>

        {/* Legal & Social in Sidebar */}
        <div className="pt-8 text-[11px] text-black/80 space-y-4">
          <div className="flex flex-col gap-1.5 font-normal text-black/75">
            <button
              type="button"
              onClick={() => onOpenInfo('terms')}
              className="text-left hover:underline cursor-pointer"
            >
              {t('Terms of Service')}
            </button>
            <button
              type="button"
              onClick={() => onOpenInfo('privacy')}
              className="text-left hover:underline cursor-pointer"
            >
              {t('Privacy Policy')}
            </button>
            <button
              type="button"
              onClick={() => onOpenInfo('privacy')}
              className="text-left hover:underline cursor-pointer"
            >
              {t('Consumer Health Data Privacy Policy')}
            </button>
            <button
              type="button"
              onClick={() => onOpenInfo('terms')}
              className="text-left hover:underline cursor-pointer"
            >
              {t('Patents')}
            </button>
            <button
              type="button"
              onClick={() => onOpenInfo('privacy')}
              className="text-left hover:underline cursor-pointer"
            >
              {t('Your Privacy Choices')}
            </button>
            <button
              type="button"
              onClick={() => onOpenInfo('privacy')}
              className="text-left hover:underline cursor-pointer"
            >
              {t('Do Not Sell or Share My Personal Information')}
            </button>
            <button
              type="button"
              onClick={() => onOpenInfo('guidelines')}
              className="text-left hover:underline cursor-pointer"
            >
              {t('Community Guidelines')}
            </button>
            <button
              type="button"
              onClick={() => onOpenInfo('terms')}
              className="text-left hover:underline cursor-pointer"
            >
              {t('Israel Settlement Agreement')}
            </button>
            <button
              type="button"
              onClick={() => onOpenInfo('contact')}
              className="text-left hover:underline cursor-pointer"
            >
              {t('Contact')}
            </button>
          </div>

          <div>
            <span className="font-extrabold uppercase tracking-wider text-[10px] text-black block mb-2">
              {t('FOLLOW US')}
            </span>
            <div className="flex items-center gap-3 text-black">
              <a
                href="https://facebook.com"
                target="_blank"
                rel="noreferrer"
                className="hover:opacity-60"
                aria-label="Facebook"
              >
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
                </svg>
              </a>
              <a
                href="https://twitter.com"
                target="_blank"
                rel="noreferrer"
                className="hover:opacity-60"
                aria-label="Twitter"
              >
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                </svg>
              </a>
              <a
                href="https://instagram.com"
                target="_blank"
                rel="noreferrer"
                className="hover:opacity-60"
                aria-label="Instagram"
              >
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
                </svg>
              </a>
              <a
                href="https://youtube.com"
                target="_blank"
                rel="noreferrer"
                className="hover:opacity-60"
                aria-label="YouTube"
              >
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                </svg>
              </a>
              <a
                href="https://tiktok.com"
                target="_blank"
                rel="noreferrer"
                className="hover:opacity-60"
                aria-label="TikTok"
              >
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M12.525.02c1.31 0 2.59.39 3.67 1.12.92.62 1.63 1.49 2.05 2.51.57.06 1.13.19 1.67.38v3.47c-.55-.17-1.12-.27-1.7-.29v6.52c0 4.42-3.58 8-8 8s-8-3.58-8-8 3.58-8 8-8c.34 0 .68.02 1.01.07V9.32c-.33-.08-.67-.12-1.01-.12-2.48 0-4.5 2.02-4.5 4.5s2.02 4.5 4.5 4.5 4.5-2.02 4.5-4.5V0h-2.2z" />
                </svg>
              </a>
              <a
                href="https://linkedin.com"
                target="_blank"
                rel="noreferrer"
                className="hover:opacity-60"
                aria-label="LinkedIn"
              >
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" />
                </svg>
              </a>
            </div>
          </div>

          <p className="text-[11px] font-bold text-black/90 pt-1">©2026 Grindr LLC</p>
        </div>
      </aside>

      {/* ============================================================ */}
      {/* MAIN RIGHT SECTION (Rearranged Home Canvas — No Login Option) */}
      {/* ============================================================ */}
      <main className="flex-1 min-w-0 bg-world-dots min-h-[100dvh] flex flex-col justify-between overflow-x-hidden pt-5 sm:pt-8 lg:pt-10">
        <div className="px-4 sm:px-8 lg:px-10 pb-8 max-w-6xl mx-auto w-full space-y-6">
          {/* Top Editorial Hero Section (No Login Buttons) */}
          <section className="max-w-3xl space-y-3 pt-1">
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-display font-extrabold tracking-tight text-white leading-[1.12] [text-wrap:balance]">
              {t('Discover')} <span className="text-[#ffce00]">{t('Connections')}</span>{' '}
              {t('Near You')}
            </h1>

            <p className="text-sm sm:text-base text-neutral-300 font-normal leading-relaxed max-w-xl">
              {t('Browse verified profiles nearby, explore real-time availability, and connect directly.')}
            </p>

            <div className="flex items-center gap-2.5 text-xs text-neutral-400 font-medium pt-0.5">
              <span>{t('100% Discreet')}</span>
              <span aria-hidden="true">·</span>
              <span>{t('Real-Time Radar')}</span>
              <span aria-hidden="true">·</span>
              <span>{t('Verified Profiles')}</span>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {onOpenPrivateChat && (
                <button
                  type="button"
                  onClick={() => onOpenPrivateChat()}
                  className="px-6 py-3 min-h-[44px] bg-[#ffce00] hover:bg-[#f2c300] text-black font-bold text-sm rounded-full transition-all active:scale-95 flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <MessageSquare className="w-4 h-4 fill-black" />
                  <span>{t('Open Nearby Chat')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onOpenGetApp}
                className="px-5 py-3 min-h-[44px] bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-sm rounded-full transition-all active:scale-95 flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-4 h-4 text-[#ffce00]" />
                <span>{t('Get the App')}</span>
              </button>
            </div>
          </section>

          {/* Featured Profiles Carousel Showcase */}
          <section id="explore-profiles" className="scroll-mt-16">
            <ProfileCarousel
              profiles={profiles.filter((p) => !p.isHidden)}
              onSelectProfile={onSelectProfile}
            />
          </section>
        </div>

        {/* Feature Highlights Section */}
        <section className="px-4 sm:px-8 lg:px-10 py-10 sm:py-12 border-t border-white/10 bg-black/45 backdrop-blur-sm">
          <div className="max-w-6xl mx-auto">
            <div className="mb-8 max-w-2xl">
              <span className="text-xs font-bold tracking-widest uppercase text-[#ffce00]">
                {t('BUILT FOR CONNECTION')}
              </span>
              <h2 className="text-2xl sm:text-3xl font-display font-extrabold text-white mt-1.5 [text-wrap:balance]">
                {t('Everything you need to meet, connect & belong')}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="p-6 bg-[#141417]/80 border border-white/10 rounded-2xl hover:border-white/20 transition-colors">
                <div className="w-11 h-11 rounded-xl bg-[#ffce00] text-black flex items-center justify-center mb-4">
                  <Globe className="w-5 h-5 text-black" />
                </div>
                <h3 className="text-lg font-bold text-white mb-2">
                  {t('Distance-Based Radar')}
                </h3>
                <p className="text-neutral-400 text-sm leading-relaxed">
                  {t('Discover guys within meters of you. Browse with customizable distance filters, tribes, and real-time online status.')}
                </p>
              </div>

              <div className="p-6 bg-[#141417]/80 border border-white/10 rounded-2xl hover:border-white/20 transition-colors">
                <div className="w-11 h-11 rounded-xl bg-[#ffce00] text-black flex items-center justify-center mb-4">
                  <Heart className="w-5 h-5 text-black fill-black" />
                </div>
                <h3 className="text-lg font-bold text-white mb-2">
                  {t('Grindr for Equality')}
                </h3>
                <p className="text-neutral-400 text-sm leading-relaxed">
                  {t('We leverage technology to champion LGBTQ+ rights, distribute free HIV tests, and mobilize community relief around the world.')}
                </p>
              </div>
            </div>

            {/* Bottom Callout Banner (Get App / Unlimited — No Login) */}
            <div className="mt-8 p-6 sm:p-8 bg-gradient-to-r from-[#ffce00]/15 via-[#141417] to-[#141417] border border-[#ffce00]/25 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
              <div>
                <h3 className="text-xl sm:text-2xl font-bold text-white">
                  {t('Join millions of guys worldwide.')}
                </h3>
                <p className="text-neutral-300 text-sm mt-1">
                  {t('Download the mobile app or explore Grindr Unlimited benefits.')}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0 w-full md:w-auto">
                <button
                  type="button"
                  onClick={onOpenUnlimited}
                  className="flex-1 md:flex-none px-6 py-3 min-h-[44px] bg-[#ffce00] hover:bg-[#ebd200] text-black font-bold text-sm rounded-full transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4 text-black" />
                  <span>{t('Explore Unlimited')}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenGetApp}
                  className="flex-1 md:flex-none px-6 py-3 min-h-[44px] bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-sm rounded-full transition-all active:scale-95 cursor-pointer whitespace-nowrap"
                >
                  {t('Get App')}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Quiet Footer */}
        <footer className="px-4 sm:px-8 lg:px-10 py-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-neutral-500">
          <p>
            {t('© 2026 Grindr LLC. Grindr is a registered trademark of Grindr LLC.')}
          </p>
        </footer>
      </main>
    </div>
  );
};
