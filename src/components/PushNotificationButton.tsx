import React, { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, Check, Loader2, Smartphone, X } from 'lucide-react';
import {
  getWebPushStatus,
  sendTestPushNotification,
  subscribeToWebPush,
  unsubscribeFromWebPush,
  WebPushStatus,
} from '../utils/webPushClient';
import { useTranslation } from '../utils/i18n';

interface PushNotificationButtonProps {
  role: 'admin' | 'visitor';
  variant?: 'pill' | 'banner' | 'card' | 'icon';
  onStatusChange?: (status: WebPushStatus) => void;
}

export const PushNotificationButton: React.FC<PushNotificationButtonProps> = ({
  role,
  variant = 'pill',
  onStatusChange,
}) => {
  const { t } = useTranslation();
  const [pushStatus, setPushStatus] = useState<WebPushStatus>('default');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [dismissedBanner, setDismissedBanner] = useState(() => {
    try {
      return sessionStorage.getItem(`grindr_push_banner_dismissed_${role}`) === '1';
    } catch {
      return false;
    }
  });

  const refreshStatus = async () => {
    const res = await getWebPushStatus();
    setPushStatus(res.status);
    onStatusChange?.(res.status);
  };

  useEffect(() => {
    void refreshStatus();
  }, [role]);

  const handleEnable = async () => {
    setBusy(true);
    setFeedback(null);
    const res = await subscribeToWebPush(role);
    setPushStatus(res.status);
    onStatusChange?.(res.status);
    if (!res.ok && res.error) {
      setFeedback(res.error);
    } else if (res.ok) {
      setFeedback(t('Push alerts active on this device!'));
    }
    setBusy(false);
  };

  const handleDisable = async () => {
    setBusy(true);
    setFeedback(null);
    await unsubscribeFromWebPush();
    await refreshStatus();
    setFeedback(t('Push notifications paused on this device.'));
    setBusy(false);
  };

  const handleSendTest = async () => {
    setTesting(true);
    setFeedback(null);
    const res = await sendTestPushNotification(role);
    setFeedback(res.message);
    setTesting(false);
  };

  if (variant === 'icon') {
    if (pushStatus === 'unsupported') return null;
    const isActive = pushStatus === 'subscribed';
    return (
      <button
        type="button"
        onClick={() => (isActive ? void handleDisable() : void handleEnable())}
        disabled={busy}
        className={`w-9 h-9 flex items-center justify-center rounded-full transition-colors cursor-pointer ${
          isActive
            ? 'text-[#ffce00] bg-[#ffce00]/15 hover:bg-[#ffce00]/25'
            : 'text-neutral-300 hover:text-[#ffce00] hover:bg-white/10'
        }`}
        title={
          isActive
            ? t('Push alerts enabled (tap to pause)')
            : pushStatus === 'ios-needs-install'
            ? t('Add to Home Screen on iPhone to enable push alerts')
            : t('Enable instant message push alerts')
        }
        aria-label={t('Toggle push notifications')}
      >
        {busy ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : isActive ? (
          <BellRing className="w-4 h-4" />
        ) : pushStatus === 'denied' ? (
          <BellOff className="w-4 h-4 text-rose-400" />
        ) : (
          <Bell className="w-4 h-4" />
        )}
      </button>
    );
  }

  if (variant === 'banner') {
    if (
      dismissedBanner ||
      pushStatus === 'subscribed' ||
      pushStatus === 'unsupported' ||
      pushStatus === 'denied'
    ) {
      return null;
    }

    return (
      <div className="mx-3 mt-2 px-3 py-2 bg-[#16161b] border border-[#ffce00]/30 rounded-xl flex items-center justify-between gap-2 text-xs shadow-sm">
        <div className="flex items-center gap-2 min-w-0">
          {pushStatus === 'ios-needs-install' ? (
            <Smartphone className="w-4 h-4 text-[#ffce00] shrink-0" />
          ) : (
            <Bell className="w-4 h-4 text-[#ffce00] shrink-0" />
          )}
          <span className="text-neutral-200 truncate">
            {pushStatus === 'ios-needs-install'
              ? t('Add to Home Screen for instant reply alerts')
              : t('Get instant browser alerts for new replies')}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {pushStatus !== 'ios-needs-install' && (
            <button
              type="button"
              onClick={() => void handleEnable()}
              disabled={busy}
              className="px-2.5 py-1 rounded-lg bg-[#ffce00] hover:bg-[#ebd200] text-black font-black text-[11px] cursor-pointer flex items-center gap-1"
            >
              {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
              <span>{t('Allow')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setDismissedBanner(true);
              try {
                sessionStorage.setItem(`grindr_push_banner_dismissed_${role}`, '1');
              } catch {
                // ignore
              }
            }}
            className="p-1 text-neutral-400 hover:text-white cursor-pointer"
            aria-label={t('Dismiss notification banner')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  if (variant === 'pill') {
    if (pushStatus === 'unsupported') return null;
    const isActive = pushStatus === 'subscribed';
    return (
      <button
        type="button"
        onClick={() => (isActive ? void handleSendTest() : void handleEnable())}
        disabled={busy || testing}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
          isActive
            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25'
            : pushStatus === 'denied'
            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
            : 'bg-[#ffce00]/15 text-[#ffce00] border-[#ffce00]/35 hover:bg-[#ffce00]/25'
        }`}
        title={
          isActive
            ? 'Web Push Active (Click to send test push)'
            : 'Enable instant Web Push notifications on this device'
        }
      >
        {busy || testing ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : isActive ? (
          <BellRing className="w-3.5 h-3.5" />
        ) : (
          <Bell className="w-3.5 h-3.5" />
        )}
        <span className="hidden sm:inline">
          {isActive ? 'Push Active' : pushStatus === 'denied' ? 'Push Blocked' : 'Enable Push'}
        </span>
      </button>
    );
  }

  // Full Card variant (for Admin Settings)
  return (
    <div className="space-y-3 pt-3 border-t border-white/5 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <div className="flex items-center gap-2 text-neutral-200 font-bold">
            <span>Service Worker Web Push:</span>
            {pushStatus === 'subscribed' ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px] font-black">
                <Check className="w-3 h-3" /> Active on this device
              </span>
            ) : pushStatus === 'ios-needs-install' ? (
              <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[11px] font-bold">
                Install to iPhone Home Screen First
              </span>
            ) : pushStatus === 'denied' ? (
              <span className="px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[11px] font-bold">
                Blocked in Browser Settings
              </span>
            ) : pushStatus === 'unsupported' ? (
              <span className="text-neutral-400">Unsupported in this browser</span>
            ) : (
              <span className="text-amber-300 font-semibold">Not subscribed yet</span>
            )}
          </div>
          <p className="text-[11px] text-neutral-400 mt-1">
            Receive lock-screen &amp; background alerts on mobile (iOS Home Screen app, Android) and desktop even when the tab is closed.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {pushStatus === 'subscribed' ? (
            <>
              <button
                type="button"
                onClick={() => void handleSendTest()}
                disabled={testing}
                className="px-3 py-1.5 bg-[#ffce00] hover:bg-[#ebd200] text-black font-black rounded-xl cursor-pointer flex items-center gap-1.5"
              >
                {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BellRing className="w-3.5 h-3.5" />}
                <span>Send Test Alert</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDisable()}
                disabled={busy}
                className="px-3 py-1.5 bg-white/10 hover:bg-white/15 text-neutral-300 font-bold rounded-xl cursor-pointer"
              >
                Pause
              </button>
            </>
          ) : pushStatus !== 'unsupported' && pushStatus !== 'denied' ? (
            <button
              type="button"
              onClick={() => void handleEnable()}
              disabled={busy}
              className="px-3.5 py-2 bg-[#ffce00] hover:bg-[#ebd200] text-black font-black rounded-xl cursor-pointer flex items-center gap-1.5"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bell className="w-3.5 h-3.5" />}
              <span>Enable Device Push Alerts</span>
            </button>
          ) : null}
        </div>
      </div>

      {feedback && (
        <div className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-[11px] text-neutral-200">
          {feedback}
        </div>
      )}
    </div>
  );
};
