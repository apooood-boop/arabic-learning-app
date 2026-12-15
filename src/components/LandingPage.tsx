import {
  ArrowLeft,
  Award,
  BookOpen,
  ClipboardCheck,
  Headphones,
  Layers,
  LogIn,
  PenLine,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { applySmartPartialTashkeel } from '../utils/arabic';

interface LandingPageProps {
  onGetStarted: (mode: 'login' | 'register') => void;
}

const PRACTICAL_FEATURES = [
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
    iconTint: 'bg-[#FBF3DC] text-[#9A6F14] border-[#E8B948]/50',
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
      'إتقان الكتابة والتمييز بين الكلمات المتقاربة.',
    Icon: PenLine,
    iconTint: 'bg-[#FBF3DC] text-[#9A6F14] border-[#E8B948]/50',
  },
  {
    number: '05',
    titleAr: 'امتحانات تكيفية شاملة',
    titleEn: 'Adaptive Exams',
    descriptionAr:
      'قياس الفهم السياقي والمفردات بتلميحات ذكية.',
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
    iconTint: 'bg-[#FBF3DC] text-[#9A6F14] border-[#E8B948]/50',
  },
] as const;

const SIMPLE_STEPS = [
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

  return (
    <div className="flex-1 bg-[#FAFBF8]">
      {/* 1. Hero Section */}
      <section
        dir="rtl"
        lang="ar"
        className="relative overflow-hidden border-b border-[#3E522D] bg-[linear-gradient(135deg,#24301B_0%,#3E522D_100%)] text-[#FAFBF8]"
      >
        <div className="islamic-geo-pattern pointer-events-none absolute inset-0 opacity-45" />
        <div className="pointer-events-none absolute -top-28 -right-24 h-80 w-80 rounded-full bg-[#D4A338]/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 -left-24 h-80 w-80 rounded-full bg-[#DCE5D3]/10 blur-3xl" />

        <div className="relative mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8 lg:py-16">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
            {/* Hero Proposition */}
            <div className="lg:col-span-7 flex flex-col justify-center space-y-5 text-right animate-fade-slide-up">
              <div className="space-y-3">
                <p className="font-arabic-cairo text-xs sm:text-sm font-bold text-[#E8B948] tracking-wide">
                  جميع مسارات التعلّم الأساسية مجانية بالكامل · Free Core Learning
                </p>

                <h1 className="font-arabic-scheherazade text-3xl sm:text-5xl lg:text-[50px] font-bold text-white leading-[1.35] [text-wrap:balance]">
                  قَلَم — تعلّم العربية بالفهم، والسياق، والممارسة الحيّة
                  <span
                    dir="ltr"
                    className="mt-2 block font-display text-base sm:text-xl font-semibold text-[#E8B948]/95 tracking-normal"
                  >
                    Qalam — Learn Arabic in Context
                  </span>
                </h1>

                <p className="font-arabic-cairo text-sm sm:text-base text-[#EEF2E9] leading-relaxed max-w-2xl">
                  منصّة متكاملة لقراءة العربية بالتشكيل الذكي وفهم التراكيب، مع الاستماع والنطق والإملاء والامتحانات التكيفية.
                  جميع مسارات التعلّم الأساسية مجانية بالكامل لتتقدّم بثقة من المستوى المبتدئ إلى المتقدّم.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onGetStarted('register')}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#D4A338] to-[#E8B948] px-5 sm:px-6 py-3 text-[13px] sm:text-base font-bold text-[#1F2718] hover:brightness-105 shadow-md transition-all cursor-pointer touch-manipulation active:scale-[0.98] whitespace-nowrap"
                >
                  <span className="font-arabic-cairo">ابدأ التعلّم مجاناً · Start Learning Free</span>
                  <ArrowLeft className="h-4 w-4 shrink-0 text-[#1F2718]" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => onGetStarted('login')}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-3 text-[13px] sm:text-sm font-semibold text-white hover:bg-white/20 transition-all cursor-pointer touch-manipulation active:scale-[0.98] whitespace-nowrap"
                >
                  <LogIn className="h-4 w-4 shrink-0 text-[#E8B948]" aria-hidden="true" />
                  <span className="font-arabic-cairo">تسجيل الدخول · Sign In</span>
                </button>
              </div>
            </div>

            {/* Static Context Reader Preview Card */}
            <div className="lg:col-span-5 flex flex-col justify-center animate-fade-slide-up animate-delay-150">
              <div className="rounded-2xl border border-[#DCE5D3]/35 bg-[#FAFBF8] p-5 sm:p-6 shadow-2xl space-y-4 text-[#1F2718]">
                <div className="flex items-center justify-between gap-2 border-b border-[#DCE5D3] pb-3 text-xs text-[#5A6552]">
                  <span className="font-arabic-cairo text-sm font-bold text-[#3B4D2B]">
                    نموذج القراءة السياقية
                  </span>
                  <span dir="ltr" className="font-semibold text-[#5A6552]">
                    Context Reader
                  </span>
                </div>

                <div className="font-arabic-scheherazade text-2xl sm:text-[26px] leading-[2.1] text-[#1F2718] text-right">
                  {applySmartPartialTashkeel(sampleSentence).split('القَهوةِ').map((part, idx, arr) => (
                    <span key={idx}>
                      {part}
                      {idx < arr.length - 1 && (
                        <span className="mx-0.5 inline-block rounded-lg bg-[#FBF3DC] px-2 py-0.5 text-[#2D3B22] ring-2 ring-[#D4A338]/70">
                          القَهوةِ
                        </span>
                      )}
                    </span>
                  ))}
                </div>

                <div dir="ltr" className="rounded-xl border border-[#DCE5D3] bg-white p-4 space-y-2 shadow-2xs text-left">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span dir="rtl" lang="ar" className="font-arabic-scheherazade text-2xl font-bold text-[#1F2718]">
                        القَهوةُ
                      </span>
                      <span className="text-xs text-[#6B7861]">·</span>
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

                  <div className="flex items-center justify-between gap-2 border-t border-[#EEF2E9] pt-2 text-xs text-[#5A6552]">
                    <span dir="rtl" lang="ar" className="font-arabic-cairo">
                      اسم · الجذر: ق - هـ - و
                    </span>
                    <span className="text-[#9A6F14] font-semibold">Contextual lookup</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Six Practical Features Grid */}
      <section id="features" dir="rtl" lang="ar" className="scroll-mt-20 py-12 sm:py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between text-right animate-fade-slide-up">
            <div className="space-y-1">
              <p className="font-arabic-cairo text-xs font-bold text-[#9A6F14]">
                أدوات عملية مترابطة · Core Tools
              </p>
              <h2 className="font-arabic-scheherazade text-3xl sm:text-4xl font-bold text-[#2D3B22] [text-wrap:balance]">
                مزايا التعلّم في قَلَم
              </h2>
            </div>
            <p className="font-arabic-cairo text-xs sm:text-sm text-[#5A6552] max-w-md leading-relaxed">
              ست أدوات عملية تجمع القراءة السياقية والمفردات والنطق والإملاء والامتحانات في مساحة واحدة واضحة.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PRACTICAL_FEATURES.map((feature, idx) => {
              const IconComponent = feature.Icon;
              return (
                <article
                  key={feature.number}
                  className={`animate-fade-slide-up rounded-2xl border border-[#DCE5D3] bg-white p-5 sm:p-6 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-[#3E522D]/50 hover:shadow-md flex flex-col gap-4 text-right ${
                    idx % 2 === 1 ? 'animate-delay-75' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${feature.iconTint}`}
                    >
                      <IconComponent className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <span className="font-mono text-xs font-semibold text-[#6B7861] tabular-nums">
                      {feature.number}
                    </span>
                  </div>

                  <div className="space-y-2">
                    <div>
                      <h3 className="font-arabic-scheherazade text-2xl font-bold text-[#1F2718] leading-snug">
                        {feature.titleAr}
                      </h3>
                      <p dir="ltr" className="text-right font-display text-xs font-semibold text-[#9A6F14]">
                        {feature.titleEn}
                      </p>
                    </div>
                    <p className="font-arabic-cairo text-sm text-[#3F4A37] leading-relaxed">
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
        dir="rtl"
        lang="ar"
        className="scroll-mt-20 border-y border-[#DCE5D3] bg-[#EEF2E9]/55 py-12 sm:py-14"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-right">
            <h2 className="font-arabic-scheherazade text-3xl sm:text-4xl font-bold text-[#2D3B22] [text-wrap:balance]">
              كيف تبدأ في 3 خطوات بسيطة
            </h2>
            <span dir="ltr" className="font-display text-sm sm:text-base font-bold text-[#5A6552]">
              3 Simple Steps
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {SIMPLE_STEPS.map((item) => (
              <div
                key={item.step}
                className="rounded-2xl border border-[#DCE5D3] bg-white p-5 sm:p-6 space-y-3 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm text-right"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[#EEF2E9] pb-2.5">
                  <span className="font-mono text-xs font-bold text-[#9A6F14] tabular-nums">
                    {item.step}
                  </span>
                  <span dir="ltr" className="font-display text-xs font-semibold text-[#6B7861]">
                    {item.titleEn}
                  </span>
                </div>

                <h3 className="font-arabic-scheherazade text-2xl font-bold text-[#1F2718]">
                  {item.titleAr}
                </h3>

                <p className="font-arabic-cairo text-sm text-[#3F4A37] leading-relaxed">
                  {item.descriptionAr}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Final Call-to-Action (CTA) */}
      <section dir="rtl" lang="ar" className="py-10 sm:py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-2xl bg-[linear-gradient(135deg,#24301B_0%,#3E522D_100%)] px-5 py-9 sm:px-10 sm:py-12 text-white shadow-lg">
            <div className="islamic-geo-pattern pointer-events-none absolute inset-0 opacity-40" />

            <div className="relative mx-auto max-w-2xl text-center space-y-4">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#E8B948]">
                <Sparkles className="h-4 w-4 text-[#E8B948]" aria-hidden="true" />
                <span className="font-arabic-cairo">مجاني بالكامل · Free Personal Account</span>
              </div>

              <h2 className="font-arabic-scheherazade text-3xl sm:text-4xl font-bold text-white leading-[1.45] [text-wrap:balance]">
                أنشئ حسابك المجاني وابدأ القراءة الآن
              </h2>

              <p className="font-arabic-cairo mx-auto max-w-xl text-sm text-[#DCE5D3] leading-relaxed">
                مسارات القراءة والمفردات والاستماع والإملاء والامتحانات التكيفية متاحة مجاناً للجميع.
              </p>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onGetStarted('register')}
                  className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#D4A338] to-[#E8B948] px-6 py-3 text-[13px] sm:text-base font-bold text-[#1F2718] hover:brightness-105 shadow-md transition-all cursor-pointer touch-manipulation active:scale-[0.98] whitespace-nowrap"
                >
                  <span className="font-arabic-cairo">ابدأ التعلّم مجاناً · Start Learning Free</span>
                  <ArrowLeft className="h-4 w-4 shrink-0 text-[#1F2718]" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => onGetStarted('login')}
                  className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-3 text-[13px] sm:text-sm font-semibold text-white hover:bg-white/20 transition-all cursor-pointer touch-manipulation active:scale-[0.98] whitespace-nowrap"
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
