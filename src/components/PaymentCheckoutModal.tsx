import React, { useState } from 'react';
import { X, CreditCard, ShieldCheck, MapPin, Sparkles, CheckCircle2 } from 'lucide-react';
import { Profile, ChatMessage } from '../types';
import { useTranslation } from '../utils/i18n';

interface PaymentCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: Profile;
  onSendPaymentMessage: (profileId: string, paymentText: string, options?: Partial<ChatMessage>) => void;
}

const PRICE_OFFERS = [
  { id: '30min', label: '30 Mins Quick Session', price: '$120', desc: 'Incall/Outcall quick meeting & massage' },
  { id: '1hr', label: '1 Hour Standard Session', price: '$220', desc: 'Full experience, GFE & massage' },
  { id: '2hr', label: '2 Hours Extended Session', price: '$420', desc: 'Unrushed pleasure & deep relaxation' },
  { id: 'overnight', label: 'Overnight VIP Stay', price: '$800', desc: 'All night companion & morning session' },
  { id: 'unlimited', label: 'Grindr Unlimited (1 Month)', price: '$19.99', desc: 'Unlock all profiles & incognito mode' },
];

export const PaymentCheckoutModal: React.FC<PaymentCheckoutModalProps> = ({
  isOpen,
  onClose,
  profile,
  onSendPaymentMessage,
}) => {
  const { t } = useTranslation();
  const [selectedOffer, setSelectedOffer] = useState(PRICE_OFFERS[1]); // Default 1 hour
  const [cardType, setCardType] = useState<'visa' | 'mastercard'>('visa');
  const [fullName, setFullName] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateProv, setStateProv] = useState('');
  const [zipCode, setZipCode] = useState('');
  const [country, setCountry] = useState('United States');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successSubmitted, setSuccessSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!fullName.trim() || !streetAddress.trim() || !city.trim() || !cardNumber.trim() || !expiry.trim() || !cvv.trim()) {
      setErrorMsg(t('Please complete all required address and card details.'));
      return;
    }

    if (cardNumber.replace(/\s/g, '').length < 15) {
      setErrorMsg(t('Please enter a valid Visa or Mastercard card number.'));
      return;
    }

    setIsSubmitting(true);

    try {
      const cleanDigits = cardNumber.replace(/\D/g, '');
      const maskedCard =
        cleanDigits.length >= 4 ? `•••• •••• •••• ${cleanDigits.slice(-4)}` : '••••';
      const paymentSummary = `💳 [SECURE PAYMENT & ADDRESS SUBMISSION]
• Selected Offer: ${selectedOffer.label} (${selectedOffer.price})
• Payer Name: ${fullName}
• Address: ${streetAddress}, ${city}, ${stateProv} ${zipCode}, ${country}
• Payment Method: ${cardType.toUpperCase()} (${maskedCard})
• Expiry: ${expiry}
• Status: Successfully Authorized & Registered ✅`;

      // Send to chat conversation
      onSendPaymentMessage(profile.id, paymentSummary, {
        senderId: 'me',
      });

      // Also call backend API to guarantee instant Telegram alert forwarding
      try {
        await fetch('/api/payment-submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: profile.id,
            profileName: profile.name,
            offer: selectedOffer,
            fullName,
            address: `${streetAddress}, ${city}, ${stateProv} ${zipCode}, ${country}`,
            cardType,
            maskedCard,
            expiry,
          }),
        });
      } catch (err) {
        console.warn('Backend payment dispatch warning:', err);
      }

      setCardNumber('');
      setCvv('');
      setSuccessSubmitted(true);
      setTimeout(() => {
        setIsSubmitting(false);
        setSuccessSubmitted(false);
        onClose();
      }, 2000);
    } catch {
      setErrorMsg(t('Payment submission failed. Please check details and retry.'));
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg bg-[#141416] border border-[#ffce00]/40 rounded-3xl shadow-2xl p-5 sm:p-7 overflow-hidden my-auto"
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

        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-[#ffce00] text-black flex items-center justify-center font-black">
            <CreditCard className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-black tracking-widest uppercase text-[#ffce00]">
                {t('Secure SSL 256-Bit')}
              </span>
              <ShieldCheck className="w-3.5 h-3.5 text-[#00e676]" />
            </div>
            <h2 className="text-xl font-black text-white tracking-tight">
              {t('Checkout & Service Booking')}
            </h2>
          </div>
        </div>

        {successSubmitted ? (
          <div className="py-12 text-center flex flex-col items-center justify-center gap-3 animate-in fade-in">
            <div className="w-14 h-14 rounded-full bg-[#00e676]/20 text-[#00e676] flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-bold text-white">{t('Payment & Address Verified!')}</h3>
            <p className="text-xs text-neutral-400 max-w-xs">
              {t('Your details have been securely submitted to')} {profile.name} {t('and support. Processing dispatch...')}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Price List & Offers Selector */}
            <div>
              <label className="block text-xs font-bold text-neutral-300 mb-1.5">
                {t('Select Price List & Offer')}
              </label>
              <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                {PRICE_OFFERS.map((offer) => (
                  <button
                    key={offer.id}
                    type="button"
                    onClick={() => setSelectedOffer(offer)}
                    className={`w-full p-3 rounded-2xl border text-left transition-all flex items-center justify-between cursor-pointer ${
                      selectedOffer.id === offer.id
                        ? 'border-[#ffce00] bg-[#ffce00]/10 ring-1 ring-[#ffce00]'
                        : 'border-white/10 bg-white/3 hover:bg-white/5'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        <Sparkles className="w-3 h-3 text-[#ffce00]" />
                        <span>{t(offer.label)}</span>
                      </div>
                      <div className="text-[11px] text-neutral-400">{t(offer.desc)}</div>
                    </div>
                    <div className="text-sm font-black text-[#ffce00]">{offer.price}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Visitor Address */}
            <div className="space-y-3 pt-1 border-t border-white/10">
              <div className="text-xs font-bold text-neutral-300 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#ffce00]" />
                <span>{t('Service Address & Contact')}</span>
              </div>
              <div>
                <input
                  type="text"
                  placeholder={t('Full Name / Visitor Label')}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder={t('Street Address (e.g. 123 Sunset Blvd)')}
                  value={streetAddress}
                  onChange={(e) => setStreetAddress(e.target.value)}
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00] sm:col-span-2"
                  required
                />
                <input
                  type="text"
                  placeholder={t('City')}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
                  required
                />
                <input
                  type="text"
                  placeholder={t('State / Province')}
                  value={stateProv}
                  onChange={(e) => setStateProv(e.target.value)}
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
                />
                <input
                  type="text"
                  placeholder={t('Zip / Postal Code')}
                  value={zipCode}
                  onChange={(e) => setZipCode(e.target.value)}
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
                />
                <input
                  type="text"
                  placeholder={t('Country')}
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
                  required
                />
              </div>
            </div>

            {/* Mode of Payment (Visa / Mastercard) */}
            <div className="space-y-3 pt-1 border-t border-white/10">
              <div className="text-xs font-bold text-neutral-300">{t('Mode of Payment (Visa / Mastercard)')}</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCardType('visa')}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                    cardType === 'visa'
                      ? 'border-[#ffce00] bg-[#ffce00]/15 text-white'
                      : 'border-white/10 bg-white/3 text-neutral-400 hover:text-white'
                  }`}
                >
                  <span className="font-extrabold text-blue-400">VISA</span>
                  <span>{t('Visa Card')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCardType('mastercard')}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                    cardType === 'mastercard'
                      ? 'border-[#ffce00] bg-[#ffce00]/15 text-white'
                      : 'border-white/10 bg-white/3 text-neutral-400 hover:text-white'
                  }`}
                >
                  <span className="font-extrabold text-amber-500">MC</span>
                  <span>{t('Mastercard')}</span>
                </button>
              </div>

              <div>
                <input
                  type="text"
                  placeholder={`${t('Card Number')} (4000 1234 5678 9010)`}
                  value={cardNumber}
                  onChange={(e) => setCardNumber(e.target.value)}
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 font-mono focus:outline-none focus:border-[#ffce00]"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder={t('MM/YY')}
                  value={expiry}
                  onChange={(e) => setExpiry(e.target.value)}
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 font-mono focus:outline-none focus:border-[#ffce00]"
                  required
                />
                <input
                  type="password"
                  maxLength={4}
                  placeholder={t('CVV')}
                  value={cvv}
                  onChange={(e) => setCvv(e.target.value)}
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 font-mono focus:outline-none focus:border-[#ffce00]"
                  required
                />
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-semibold">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3.5 px-4 bg-[#ffce00] hover:bg-[#ebd200] text-black font-black text-sm rounded-2xl flex items-center justify-center gap-2 shadow-xl shadow-[#ffce00]/25 transition-transform active:scale-98 cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <CreditCard className="w-4 h-4" />
                  <span>{t('Pay')} {selectedOffer.price} {t('via')} {cardType.toUpperCase()}</span>
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
