import {
  ArrowLeft,
  Award,
  BookOpen,
  ClipboardCheck,
  Headphones,
  Layers,
  LogIn,
  PenLine,
  Volume2,
} from 'lucide-react';
import { applySmartPartialTashkeel } from '../utils/arabic';

interface LandingPageProps {
  onGetStarted: (mode: 'login' | 'register') => void;
}

const CORE_FEATURES = [
  {
    number: '01',
    titleAr: 'قارئ ذكي التشكيل والسياق',
    titleEn: 'Context Reader',
    descriptionAr:
      'التحكم بالتشكيل، إبراز العبارات والتعبيرات الاصطلاحية، وفهم الكلمات والتراكيب في سياقها.',
    Icon: BookOpen,
    iconTint: 'bg-[#EEF2E9] text-[#2D3B22] border-[#DCE5D3]',
  },
  {
    number: '02',
    titleAr: 'كروت مفردات وتراكيب ذكية',
    titleEn: 'Smart Flashcards',
    descriptionAr:
      'حفظ الكلمات والعبارات مع الجذر والنطق والأمثلة وتتبّع الإتقان.',
    Icon: Layers,
    iconTint: 'bg-[#FBF3DC] text-[#9A6F14] border-[#E8B948]/55',
  },
  {
    number: '03',
    titleAr: 'استوديو الاستماع والنطق المتدرج',
    titleEn: 'Audio & Speaking',
    descriptionAr:
      'تقييم متدرج يراعي مستوى الطالب: مبتدئ، متوسط، متقدم.',
    Icon: Headphones,
    iconTint: 'bg-[#EEF2E9] text-[#2D3B22] border-[#DCE5D3]',
  },
  {
    number: '04',
    titleAr: 'الإملاء والمتشابهات',
    titleEn: 'Dictation & Look-Alikes',
    descriptionAr:
      'إتقان الكتابة والتمييز بين الكلمات المتقاربة في الشكل والنطق.',
    Icon: PenLine,
    iconTint: 'bg-[#FBF3DC] text-[#9A6F14] border-[#E8B948]/55',
  },
  {
    number: '05',
    titleAr: 'امتحانات تكيفية شاملة',
    titleEn: 'Adaptive Exams',
    descriptionAr:
      'قياس الفهم السياقي والمفردات بتلميحات ذكية تناسب تقدّمك.',
    Icon: ClipboardCheck,
    iconTint: 'bg-[#EEF2E9] text-[#2D3B22] border-[#DCE5D3]',
  },
  {
    number: '06',
    titleAr: 'تعلّم مجاني ونظام مكافآت محفّز',
    titleEn: 'Free Core & Rewards',
    descriptionAr:
      'اكسب النقاط من دراستك وافتح بها أدوات متقدمة وسمات قراءة وأوسمة.',
    Icon: Award,
    iconTint: 'bg-[#FBF3DC] text-[#9A6F14] border-[#E8B948]/55',
  },
] as const;

const STUDY_STEPS = [
  {
    step: '01',
    titleAr: 'اقرأ واكتشف',
    titleEn: 'Read',
    descriptionAr:
      'اختر درساً أو نصاً، تحكّم بالتشكيل أو إبراز العبارات، واضغط على الكلمات والتراكيب لفهمها في سياقها.',
  },
  {
    step: '02',
    titleAr: 'احفظ وتدرّب',
    titleEn: 'Practice',
    descriptionAr:
      'أضف الكروت إلى مفرداتك، ومارس الاستماع والنطق حسب مستواك، والإملاء والامتحانات التكيفية.',
  },
  {
    step: '03',
    titleAr: 'اكسب وارتقِ',
    titleEn: 'Unlock',
    descriptionAr:
      'اجمع النقاط من دراستك وسلسلتك اليومية لفتح أدوات متقدمة وسمات مريحة وأوسمة تميّز.',
  },
] as const;

export function LandingPage({ onGetStarted }: LandingPageProps) {
  const sampleSentence =
    'في الصَّباحِ الباكِرِ، يفتَحُ الباعةُ أبوابَ السّوقِ القَديمِ وتفوحُ رائِحةُ القَهوةِ العَرَبيّةِ.';
  const formattedSample = applySmartPartialTashkeel(sampleSentence);

  return (
    <div className="flex-1 bg-[#FAFBF8]">
      {/* 1. Hero Section */}
      <section className="relative overflow-hidden border-b border-[#3E522D] bg-[linear-gradient(135deg,#24301B_0%,#3E522D_100%)] text-[#FAFBF8]">
        <div className="islamic-geo-pattern pointer-events-none absolute inset-0 opacity-45" />
        <div className="pointer-events-none absolute -top-28 -right-24 h-80 w-80 rounded-full bg-[#D4A338]/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 -left-24 h-80 w-80 rounded-full bg-[#DCE5D3]/10 blur-3xl" />

        <div className="relative mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8 lg:py-18">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-10 items-stretch">
            {/* Value Proposition Column */}
            <div className="lg:col-span-7 flex flex-col justify-center space-y-5 animate-fade-slide-up">
              <div className="space-y-3.5 text-right" dir="rtl">
                <p className="font-arabic-cairo text-xs sm:text-sm font-bold text-[#E8B948]">
                  جميع المسارات الأساسية مجانية بالكامل · Free Core Learning
                </p>

                <h1 className="font-arabic-scheherazade text-3xl sm:text-5xl lg:text-[50px] font-bold text-white leading-[1.42] [text-wrap:balance]">
                  قَلَم — تعلّم العربية بالفهم، والسياق، والممارسة الحيّة
                  <span
                    dir="ltr"
                    className="mt-1.5 block font-display text-base sm:text-xl font-semibold tracking-tight text-[#DCE5D3]"
                  >
                    Qalam — Learn Arabic in Context
                  </span>
                </h1>

                <p className="font-arabic-cairo text-sm sm:text-base text-[#EEF2E9] leading-relaxed max-w-2xl">
                  اقرأ النصوص العربية بتشكيل قابل للتحكم مع إبراز العبارات والتراكيب، ثم رسّخ تعلمك بكروت المراجعة، والاستماع والنطق، والإملاء، والامتحانات التكيفية. جميع مسارات التعلّم الأساسية مجانية بالكامل.
                </p>
              </div>

              <div
                dir="rtl"
                className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1"
              >
                <button
                  type="button"
                  onClick={() => onGetStarted('register')}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#D4A338] to-[#E8B948] px-5 sm:px-6 py-3 text-[13px] sm:text-base font-bold text-[#1F2718] hover:brightness-105 shadow-md transition-all cursor-pointer touch-manipulation active:scale-[0.98] whitespace-nowrap"
                >
                  <span className="font-arabic-cairo">
                    ابدأ التعلّم مجاناً · Start Learning Free
                  </span>
                  <ArrowLeft className="h-4 w-4 shrink-0 text-[#1F2718]" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => onGetStarted('login')}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-3 text-sm font-semibold text-white hover:bg-white/20 transition-all cursor-pointer touch-manipulation active:scale-[0.98] whitespace-nowrap"
                >
                  <LogIn className="h-4 w-4 shrink-0 text-[#E8B948]" aria-hidden="true" />
                  <span className="font-arabic-cairo">تسجيل الدخول · Sign In</span>
                </button>
              </div>
            </div>

            {/* Interactive Reading Preview Card */}
            <div className="lg:col-span-5 flex flex-col justify-center animate-fade-slide-up animate-delay-150">
              <div className="rounded-2xl border border-[#DCE5D3]/35 bg-[#FAFBF8] p-5 sm:p-6 shadow-2xl space-y-4 text-[#1F2718]">
                <div className="flex items-center justify-between gap-2 border-b border-[#DCE5D3] pb-3 text-xs text-[#5A6552]">
                  <span className="font-semibold text-[#2D3B22]">Context Reader</span>
                  <span dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#3B4D2B]">
                    معاينة القارئ الذكي
                  </span>
                </div>

                <div
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-scheherazade text-2xl sm:text-[26px] leading-[2.15] text-[#1F2718] text-right"
                >
                  {formattedSample.split('القَهوةِ').map((part, idx, arr) => (
                    <span key={idx}>
                      {part}
                      {idx < arr.length - 1 && (
                        <span className="mx-0.5 inline-block rounded-lg bg-[#FBF3DC] px-2 py-0.5 text-[#2D3B22] ring-2 ring-[#D4A338]/75">
                          القَهوةِ
                        </span>
                      )}
                    </span>
                  ))}
                </div>

                <div className="rounded-xl border border-[#DCE5D3] bg-white p-4 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span dir="rtl" lang="ar" className="font-arabic-scheherazade text-2xl font-bold text-[#1F2718]">
                        القَهوةُ
                      </span>
                      <span className="text-xs text-[#6B7861]" aria-hidden="true">·</span>
                      <span className="font-mono text-xs text-[#5A6552]">al-qahwa</span>
                    </div>
                    <span
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#EEF2E9] text-[#2D3B22] border border-[#DCE5D3]"
                      aria-hidden="true"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </span>
                  </div>

                  <p className="text-sm font-bold text-[#2D3B22]">the coffee</p>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF2E9] pt-2 text-xs text-[#5A6552]">
                    <span dir="rtl" lang="ar" className="font-arabic-cairo">
                      اسم · الجذر: ق - هـ - و
                    </span>
                    <span className="text-[#9A6F14] font-semibold">Word &amp; Phrase Lookup</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. 6 Core Practical Features */}
      <section id="features" className="scroll-mt-20 py-12 sm:py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-7">
          <div dir="rtl" className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1">
              <h2 className="font-arabic-scheherazade text-3xl sm:text-4xl font-bold text-[#2D3B22] leading-tight">
                أبرز مزايا تطبيق قَلَم
                <span className="mt-0.5 block font-display text-sm sm:text-base font-semibold text-[#9A6F14]" dir="ltr">
                  Core Features Built for Real Mastery
                </span>
              </h2>
            </div>
            <p className="font-arabic-cairo text-xs sm:text-sm text-[#5A6552] max-w-md">
              ست أدوات عملية مترابطة تنقلك من قراءة النص وفهمه إلى إتقان النطق والكتابة والاختبار.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CORE_FEATURES.map((feature) => {
              const IconComponent = feature.Icon;
              return (
                <article
                  key={feature.number}
                  dir="rtl"
                  className="rounded-2xl border border-[#DCE5D3] bg-white p-5 sm:p-6 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-[#3E522D]/45 hover:shadow-sm flex flex-col gap-3.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${feature.iconTint}`}
                    >
                      <IconComponent className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <span className="font-mono text-xs font-bold text-[#9A6F14] tabular-nums">
                      {feature.number}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-right">
                    <h3 className="font-arabic-cairo text-base sm:text-[17px] font-bold text-[#1F2718] leading-snug">
                      {feature.titleAr}
                    </h3>
                    <p
                      dir="ltr"
                      className="font-display text-xs font-semibold text-[#5A6552] text-right"
                    >
                      {feature.titleEn}
                    </p>
                    <p className="font-arabic-cairo text-xs sm:text-[13px] text-[#3F4A37] leading-relaxed pt-1">
                      {feature.descriptionAr}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. How to Start in 3 Simple Steps */}
      <section
        id="how-it-works"
        className="scroll-mt-20 border-y border-[#DCE5D3] bg-[#EEF2E9]/60 py-12 sm:py-14"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-6">
          <div dir="rtl" className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-arabic-scheherazade text-3xl sm:text-[34px] font-bold text-[#2D3B22]">
              كيف تبدأ في 3 خطوات بسيطة
            </h2>
            <span className="font-display text-xs sm:text-sm font-semibold text-[#9A6F14]">
              3 Simple Steps
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {STUDY_STEPS.map((item) => (
              <div
                key={item.step}
                dir="rtl"
                className="rounded-2xl border border-[#DCE5D3] bg-white p-5 sm:p-6 space-y-2.5 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm text-right"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[#EEF2E9] pb-2.5">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="font-mono text-sm font-bold text-[#9A6F14] tabular-nums">
                      {item.step}
                    </span>
                    <span className="text-[#DCE5D3]" aria-hidden="true">·</span>
                    <h3 className="font-arabic-cairo text-base font-bold text-[#1F2718]">
                      {item.titleAr}
                    </h3>
                  </div>
                  <span className="font-display text-xs font-semibold text-[#5A6552] whitespace-nowrap">
                    {item.titleEn}
                  </span>
                </div>

                <p className="font-arabic-cairo text-xs sm:text-[13px] text-[#3F4A37] leading-relaxed">
                  {item.descriptionAr}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Final Call-to-Action */}
      <section className="py-10 sm:py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-2xl bg-[linear-gradient(135deg,#24301B_0%,#3E522D_100%)] px-6 py-9 sm:px-10 sm:py-12 text-white shadow-lg">
            <div className="islamic-geo-pattern pointer-events-none absolute inset-0 opacity-40" />

            <div dir="rtl" className="relative mx-auto max-w-2xl text-center space-y-4">
              <p className="font-arabic-cairo text-xs font-bold text-[#E8B948]">
                حساب مجاني بالكامل · Free Personal Account
              </p>

              <h2 className="font-arabic-scheherazade text-3xl sm:text-4xl font-bold text-white leading-[1.45] [text-wrap:balance]">
                ابدأ رحلتك مع العربية اليوم مجاناً
              </h2>

              <p className="font-arabic-cairo mx-auto max-w-xl text-xs sm:text-sm text-[#DCE5D3] leading-relaxed">
                أنشئ حسابك في ثوانٍ لتصل إلى جميع الدروس والمفردات وتدريبات النطق والإملاء والامتحانات التكيفية من أي جهاز.
              </p>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onGetStarted('register')}
                  className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#D4A338] to-[#E8B948] px-6 py-3 text-[13px] sm:text-base font-bold text-[#1F2718] hover:brightness-105 shadow-md transition-all cursor-pointer touch-manipulation active:scale-[0.98] whitespace-nowrap"
                >
                  <span className="font-arabic-cairo">
                    ابدأ التعلّم مجاناً · Start Learning Free
                  </span>
                  <ArrowLeft className="h-4 w-4 shrink-0 text-[#1F2718]" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => onGetStarted('login')}
                  className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-3 text-sm font-semibold text-white hover:bg-white/20 transition-all cursor-pointer touch-manipulation active:scale-[0.98] whitespace-nowrap"
                >
                  <LogIn className="h-4 w-4 shrink-0 text-[#E8B948]" aria-hidden="true" />
                  <span className="font-arabic-cairo">تسجيل الدخول · Sign In</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
