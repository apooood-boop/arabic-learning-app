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
    <div className="relative overflow-hidden rounded-2xl border border-emerald-900/15 bg-gradient-to-br from-[#FBF8F1] via-[#FAF9F5] to-[#F2F7F4] p-4 sm:p-5 shadow-sm transition-all hover:border-amber-500/30 hover:shadow-md">
      {/* Decorative luxury radial corner glow */}
      <div
        className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-gradient-to-br from-[#E8B948]/25 via-[#2D3B22]/10 to-transparent blur-2xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -left-10 -bottom-10 h-28 w-28 rounded-full bg-gradient-to-tr from-[#3E522D]/10 to-transparent blur-xl"
        aria-hidden="true"
      />

      <div className="relative z-10 flex flex-col gap-3.5">
        {/* Header: Title + Bonus Pill */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-[220px] flex-1">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#1E2916] via-[#2A3720] to-[#364728] text-[#FACC15] shadow-xs border border-amber-500/25">
              <Share2 className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <h3
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-sm font-bold text-[#1E2916] leading-snug text-right sm:text-left"
              >
                دعوة الأصدقاء والمشاركة · Invite Friends
              </h3>
              <p className="text-[11.5px] font-medium text-[#4D5A45] leading-snug">
                شارك قلم مع أصدقائك واكسب 50 نقطة لكل مسجل جديد
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/35 bg-gradient-to-br from-[#FDF8EE] to-[#F7EDD2] px-3 py-1 text-xs font-bold text-[#8A610C] shadow-2xs shrink-0">
            <Gift className="h-3.5 w-3.5 text-[#B4831D]" aria-hidden="true" />
            <span className="font-mono tabular-nums">+{REFERRAL_BONUS_POINTS} pts</span>
            <span className="text-[10px] font-semibold text-[#6B5631]">/ صديق</span>
          </div>
        </div>

        {/* Link Box & 1-Tap Copy */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-0.5">
          <div className="flex-1 flex items-center justify-between gap-2 rounded-xl border border-emerald-900/15 bg-white/90 backdrop-blur-xs px-3 py-2 text-xs font-mono text-[#2D3B22] shadow-2xs overflow-hidden">
            <span className="truncate select-all text-[11px] text-[#2F4420]">
              {getReferralUrl()}
            </span>
            <span className="shrink-0 rounded-md bg-[#EBF1E7] border border-emerald-900/10 px-2 py-0.5 text-[10.5px] font-bold text-[#202E18]">
              {referralCode}
            </span>
          </div>

          <button
            type="button"
            onClick={handleCopyLink}
            aria-label="Copy referral invite link"
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-all shadow-xs hover:shadow-sm cursor-pointer whitespace-nowrap ${
              copied
                ? 'bg-[#245D25] text-white border border-[#245D25]'
                : 'bg-gradient-to-r from-[#202E18] to-[#2D3B22] text-[#FACC15] hover:from-[#2D3B22] hover:to-[#3E522D] border border-emerald-900/20 active:scale-[0.98]'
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
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px] border-t border-emerald-900/10">
          <div className="flex items-center gap-1.5 text-[#4D5A45]">
            <Users className="h-3.5 w-3.5 text-[#2D3B22]" aria-hidden="true" />
            <span className="font-arabic-cairo font-medium">الأصدقاء المسجلون عبر رابطك:</span>
            <span className="font-mono font-bold tabular-nums text-[#1E2916]">
              {invitedCount}
            </span>
          </div>

          {canSimulate ? (
            <button
              type="button"
              onClick={onSimulateInvite}
              title="محاكاة تسجيل صديق جديد للتحقق الفوري من المكافأة (حساب المدير فقط)"
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-[#FBF3DC]/80 px-2.5 py-1 text-[10.5px] font-semibold text-[#7A540E] hover:bg-[#FBF3DC] hover:border-amber-500/50 transition-colors cursor-pointer"
            >
              <Sparkles className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
              <span>تجربة دعوة صديق (+50 نقطة · تجربة المدير)</span>
            </button>
          ) : (
            <span className="text-[10.5px] text-[#5A6552] font-medium">
              تُضاف النقاط تلقائياً فور التسجيل · Auto-credited on signup
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
