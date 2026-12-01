import { memo, useCallback, useEffect, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import type { UiLanguage } from '../types/dictionary.ts';
import { t } from '../lib/labels.ts';
import { triggerHaptic } from '../lib/native.ts';

interface Props {
  hidden: boolean;
  lang: UiLanguage;
}

export const ScrollToTopButton = memo(function ScrollToTopButton({
  hidden,
  lang,
}: Props) {
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const shouldShow = window.scrollY > 400;
      setShowScrollTop((prev) => (prev === shouldShow ? prev : shouldShow));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleClick = useCallback(() => {
    void triggerHaptic('light');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const visible = showScrollTop && !hidden;

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={t('މައްޗަށް ދޭ', 'Back to top', lang)}
      title={t('މައްޗަށް ދޭ', 'Back to top', lang)}
      className={`fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] z-25 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-[#E4DCCE] bg-[#0D6E6E] text-white shadow-lg transition-all duration-200 hover:bg-[#095555] active:scale-95 md:right-6 md:bottom-6 dark:border-[#213840] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6] ${
        visible
          ? 'translate-y-0 opacity-100'
          : 'pointer-events-none translate-y-3 opacity-0'
      }`}
    >
      <ArrowUp className="h-5 w-5" />
    </button>
  );
});
