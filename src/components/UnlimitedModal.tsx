import React, { useState } from 'react';
import { X, Check, Zap, EyeOff, Sparkles, Compass, RotateCcw, Headphones } from 'lucide-react';
import { GrindrLogo } from './GrindrLogo';
import { useTranslation } from '../utils/i18n';

export interface CustomerServicePlanSelection {
  tier: 'unlimited' | 'xtra';
  tierLabel: string;
  plan: 'annual' | 'month';
  planLabel: string;
  monthlyPrice: string;
  totalAmount: string;
}

interface UnlimitedModalProps {
  onClose: () => void;
  onDirectToCustomerService?: (selection: CustomerServicePlanSelection) => void;
}

export const UnlimitedModal: React.FC<UnlimitedModalProps> = ({
  onClose,
  onDirectToCustomerService,
}) => {
  const { t } = useTranslation();
  const [selectedPlan, setSelectedPlan] = useState<'month' | 'annual'>('annual');
  const [activeTier, setActiveTier] = useState<'unlimited' | 'xtra'>('unlimited');

  const getSelectionDetails = (
    tier: 'unlimited' | 'xtra',
    plan: 'annual' | 'month'
  ): CustomerServicePlanSelection => {
    const tierLabel = tier === 'unlimited' ? 'Grindr UNLIMITED' : 'Grindr XTRA';
    const planLabel = plan === 'annual' ? '12 Months (Billed annually)' : '1 Month (Billed monthly)';
    const monthlyPrice =
      plan === 'annual'
        ? tier === 'unlimited'
          ? '$10.99/mo'
          : '$5.99/mo'
        : tier === 'unlimited'
        ? '$19.99/mo'
        : '$9.99/mo';
    const totalAmount =
      plan === 'annual'
        ? tier === 'unlimited'
          ? '$131.88'
          : '$71.88'
        : tier === 'unlimited'
        ? '$19.99'
        : '$9.99';

    return {
      tier,
      tierLabel,
      plan,
      planLabel,
      monthlyPrice,
      totalAmount,
    };
  };

  const currentDetails = getSelectionDetails(activeTier, selectedPlan);

  const handleDirectToSupport = (plan: 'annual' | 'month') => {
    setSelectedPlan(plan);
    const details = getSelectionDetails(activeTier, plan);
    if (onDirectToCustomerService) {
      onDirectToCustomerService(details);
    } else {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl bg-[#141416] border border-[#ffce00]/30 rounded-3xl shadow-2xl p-5 sm:p-8 overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 p-2 text-neutral-400 hover:text-white rounded-full bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
          aria-label={t('Close')}
        >
          <X className="w-5 h-5" />
        </button>

        <div className="absolute -top-24 -left-24 w-60 h-60 bg-[#ffce00]/15 rounded-full blur-3xl pointer-events-none" />

        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-[#ffce00] text-black flex items-center justify-center font-black">
            <GrindrLogo iconOnly size={24} color="#000" />
          </div>
          <div>
            <span className="text-xs font-black tracking-widest uppercase text-[#ffce00] block">
              {t('Premium Access')}
            </span>
            <h2 className="text-2xl font-black text-white tracking-tight">
              Grindr Unlimited &amp; XTRA
            </h2>
          </div>
        </div>

        <p className="text-neutral-400 text-sm mb-6">
          {t('Browse without limits, unlock private provider galleries, and chat with complete privacy.')}
        </p>

        {/* Tier Selector Buttons */}
        <div className="grid grid-cols-2 gap-2 p-1 bg-white/5 rounded-2xl mb-6">
          <button
            type="button"
            onClick={() => setActiveTier('unlimited')}
            className={`py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTier === 'unlimited'
                ? 'bg-[#ffce00] text-black shadow-lg shadow-[#ffce00]/20'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Grindr UNLIMITED</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTier('xtra')}
            className={`py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTier === 'xtra'
                ? 'bg-white text-black shadow'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Grindr XTRA</span>
          </button>
        </div>

        {/* Feature List */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
          <div className="p-3 bg-white/3 border border-white/5 rounded-2xl flex items-start gap-2.5">
            <div className="w-6 h-6 rounded-lg bg-[#ffce00]/20 text-[#ffce00] flex items-center justify-center shrink-0 mt-0.5">
              <Check className="w-3.5 h-3.5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-white">{t('Unlimited Profiles')}</h4>
              <p className="text-[11px] text-neutral-400">
                {t('See all profiles nearby without any cap.')}
              </p>
            </div>
          </div>

          <div className="p-3 bg-white/3 border border-white/5 rounded-2xl flex items-start gap-2.5">
            <div className="w-6 h-6 rounded-lg bg-[#ffce00]/20 text-[#ffce00] flex items-center justify-center shrink-0 mt-0.5">
              <EyeOff className="w-3.5 h-3.5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-white">{t('Incognito Mode')}</h4>
              <p className="text-[11px] text-neutral-400">
                {t('Browse completely invisible without appearing in the grid.')}
              </p>
            </div>
          </div>

          <div className="p-3 bg-white/3 border border-white/5 rounded-2xl flex items-start gap-2.5">
            <div className="w-6 h-6 rounded-lg bg-[#ffce00]/20 text-[#ffce00] flex items-center justify-center shrink-0 mt-0.5">
              <Compass className="w-3.5 h-3.5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-white">{t('Private Albums')}</h4>
              <p className="text-[11px] text-neutral-400">
                {t('Unlock private photo galleries across member profiles.')}
              </p>
            </div>
          </div>

          <div className="p-3 bg-white/3 border border-white/5 rounded-2xl flex items-start gap-2.5">
            <div className="w-6 h-6 rounded-lg bg-[#ffce00]/20 text-[#ffce00] flex items-center justify-center shrink-0 mt-0.5">
              <RotateCcw className="w-3.5 h-3.5" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-white">{t('Unsend Messages & Read Receipts')}</h4>
              <p className="text-[11px] text-neutral-400">
                {t('Recall accidental messages and see when you are read.')}
              </p>
            </div>
          </div>
        </div>

        {/* Pricing / Payout Cards — clicking either immediately opens Customer Service real-time chat */}
        <div className="grid grid-cols-2 gap-3 mb-6">
          <button
            type="button"
            onClick={() => handleDirectToSupport('annual')}
            className={`p-3.5 rounded-2xl border cursor-pointer transition-all text-left ${
              selectedPlan === 'annual'
                ? 'border-[#ffce00] bg-[#ffce00]/10 ring-1 ring-[#ffce00]'
                : 'border-white/10 bg-white/3 hover:bg-white/5 hover:border-[#ffce00]/50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-bold text-white">{t('12 Months')}</span>
              <span className="text-[10px] bg-[#ffce00] text-black font-extrabold px-1.5 py-0.5 rounded-md">
                {t('SAVE 45%')}
              </span>
            </div>
            <div className="text-lg font-black text-white">
              {activeTier === 'unlimited' ? '$10.99' : '$5.99'}{' '}
              <span className="text-xs text-neutral-400 font-normal">/ {t('mo')}</span>
            </div>
            <div className="text-[11px] text-neutral-400">{t('Billed annually')}</div>
          </button>

          <button
            type="button"
            onClick={() => handleDirectToSupport('month')}
            className={`p-3.5 rounded-2xl border cursor-pointer transition-all text-left ${
              selectedPlan === 'month'
                ? 'border-[#ffce00] bg-[#ffce00]/10 ring-1 ring-[#ffce00]'
                : 'border-white/10 bg-white/3 hover:bg-white/5 hover:border-[#ffce00]/50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-bold text-white">{t('1 Month')}</span>
            </div>
            <div className="text-lg font-black text-white">
              {activeTier === 'unlimited' ? '$19.99' : '$9.99'}{' '}
              <span className="text-xs text-neutral-400 font-normal">/ {t('mo')}</span>
            </div>
            <div className="text-[11px] text-neutral-400">{t('Billed monthly')}</div>
          </button>
        </div>

        <button
          type="button"
          onClick={() => handleDirectToSupport(selectedPlan)}
          className="w-full py-3.5 px-4 bg-[#ffce00] hover:bg-[#ebd200] text-black font-black text-sm rounded-2xl flex items-center justify-center gap-2 shadow-xl shadow-[#ffce00]/25 transition-transform active:scale-98 cursor-pointer"
        >
          <Headphones className="w-4 h-4" />
          <span>
            {t('Chat with 24/7 Support')} — {currentDetails.tierLabel} ({currentDetails.totalAmount})
          </span>
        </button>
      </div>
    </div>
  );
};
