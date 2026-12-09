import React, { useState, useCallback } from 'react';
import { Share2, Copy, Check, Users, Gift, Sparkles } from 'lucide-react';
import { AuthUser } from '../types/arabic';
import { REFERRAL_BONUS_POINTS } from '../data/rewardsCatalog';
import { isAdminUser } from '../utils/auth';

interface ReferralShareCardProps {
  currentUser: AuthUser | null;
  referralCode: string;
  invitedCount: number;
  onSimulateInvite?: () => void;
}

export const ReferralShareCard: React.FC<ReferralShareCardProps> = ({
  currentUser,
  referralCode,
  invitedCount,
  onSimulateInvite,
}) => {
  const [copied, setCopied] = useState(false);
  const isUserAdmin = isAdminUser(currentUser);
  const canSimulate = Boolean(isUserAdmin && onSimulateInvite);

  const getReferralUrl = useCallback(() => {
    if (typeof window === 'undefined') return `https://qalam.app/?ref=${referralCode}`;
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}?ref=${encodeURIComponent(referralCode)}`;
  }, [referralCode]);

  const handleCopyLink = useCallback(async () => {
    const url = getReferralUrl();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch (err) {
      console.warn('Failed to copy referral link', err);
    }
  }, [getReferralUrl]);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#DCE5D3] bg-gradient-to-br from-[#FAFBF8] via-[#FAFBF8] to-[#F3F7EE] p-4 sm:p-5 shadow-xs transition-all hover:border-[#3E522D]/50">
      {/* Decorative top-right accent */}
      <div
        className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-gradient-to-br from-[#E8B948]/20 to-[#3E522D]/10 blur-xl"
        aria-hidden="true"
      />

      <div className="flex flex-col gap-3">
        {/* Header: Title + Bonus Pill */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-[220px] flex-1">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#2D3B22] to-[#3E522D] text-[#FACC15] shadow-xs">
              <Share2 className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <h3
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-sm font-bold text-[#1F2718] leading-snug text-right sm:text-left"
              >
                دعوة الأصدقاء والمشاركة · Invite Friends
              </h3>
              <p className="text-[11px] font-medium text-[#5A6552] leading-snug">
                شارك قلم مع أصدقائك واكسب 50 نقطة لكل مسجل جديد
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4A338]/50 bg-[#FBF3DC] px-2.5 py-1 text-xs font-bold text-[#8A610C] shrink-0">
            <Gift className="h-3.5 w-3.5 text-[#B4831D]" aria-hidden="true" />
            <span className="font-mono tabular-nums">+{REFERRAL_BONUS_POINTS} pts</span>
            <span className="text-[10px] font-semibold text-[#5A6552]">/ صديق</span>
          </div>
        </div>

        {/* Link Box & 1-Tap Copy */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
          <div className="flex-1 flex items-center justify-between gap-2 rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 text-xs font-mono text-[#2D3B22] shadow-2xs overflow-hidden">
            <span className="truncate select-all text-[11px] text-[#3B4D2B]">
              {getReferralUrl()}
            </span>
            <span className="shrink-0 rounded-md bg-[#EEF2E9] px-1.5 py-0.5 text-[10px] font-bold text-[#2D3B22]">
              {referralCode}
            </span>
          </div>

          <button
            type="button"
            onClick={handleCopyLink}
            aria-label="Copy referral invite link"
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-all shadow-xs cursor-pointer whitespace-nowrap ${
              copied
                ? 'bg-[#2F6B2E] text-white border border-[#2F6B2E]'
                : 'bg-[#2D3B22] text-[#FACC15] hover:bg-[#3E522D] border border-[#2D3B22]'
            }`}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="font-arabic-cairo">تم النسخ بنجاح!</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="font-arabic-cairo">نسخ الرابط · Copy</span>
              </>
            )}
          </button>
        </div>

        {/* Footer: Friend Counter & Simulation/Test Button (Admin Only) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] border-t border-[#EEF2E9]">
          <div className="flex items-center gap-1.5 text-[#5A6552]">
            <Users className="h-3.5 w-3.5 text-[#3E522D]" aria-hidden="true" />
            <span className="font-arabic-cairo font-medium">الأصدقاء المسجلون عبر رابطك:</span>
            <span className="font-mono font-bold tabular-nums text-[#1F2718]">
              {invitedCount}
            </span>
          </div>

          {canSimulate ? (
            <button
              type="button"
              onClick={onSimulateInvite}
              title="محاكاة تسجيل صديق جديد للتحقق الفوري من المكافأة (حساب المدير فقط)"
              className="inline-flex items-center gap-1 rounded-lg border border-[#DCE5D3] bg-white px-2 py-1 text-[10px] font-semibold text-[#3B4D2B] hover:bg-[#FBF3DC] hover:border-[#D4A338]/60 transition-colors cursor-pointer"
            >
              <Sparkles className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
              <span>تجربة دعوة صديق (+50 نقطة · تجربة المدير)</span>
            </button>
          ) : (
            <span className="text-[10.5px] text-[#6B7861] font-medium">
              تُضاف النقاط تلقائياً فور التسجيل · Auto-credited on signup
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
