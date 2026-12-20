import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface DropdownOption {
  value: string;
  label: string;
  meta?: string;
}

interface DropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: DropdownOption[];
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  searchable?: boolean;
  className?: string;
  menuClassName?: string;
  size?: 'xs' | 'sm';
  align?: 'left' | 'right';
}

interface MenuCoords {
  top?: number;
  bottom?: number;
  left: number;
  minWidth: number;
  maxHeight: number;
}

export function Dropdown({
  value,
  onChange,
  options,
  placeholder = 'Select...',
  ariaLabel,
  disabled = false,
  searchable,
  className = '',
  menuClassName = '',
  size = 'xs',
  align = 'left',
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<MenuCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const isSearchable = searchable ?? options.length > 8;

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.meta ? opt.meta.toLowerCase().includes(q) : false)
    );
  }, [options, search]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const pad = 8;
    const gap = 4;

    const spaceBelow = viewportH - rect.bottom - pad - gap;
    const spaceAbove = rect.top - pad - gap;
    const preferredMaxH = 280;
    const flipUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const availableH = Math.max(120, Math.min(preferredMaxH, flipUp ? spaceAbove : spaceBelow));

    const minWidth = Math.min(Math.max(rect.width, 160), viewportW - pad * 2);
    const estWidth = Math.min(Math.max(rect.width, 220), viewportW - pad * 2);

    let left = align === 'right' ? rect.right - estWidth : rect.left;
    left = Math.max(pad, Math.min(left, viewportW - estWidth - pad));

    setCoords({
      top: flipUp ? undefined : rect.bottom + gap,
      bottom: flipUp ? viewportH - rect.top + gap : undefined,
      left,
      minWidth,
      maxHeight: availableH,
    });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition, filteredOptions.length]);

  useEffect(() => {
    if (!open) return;

    const selectedIdx = filteredOptions.findIndex((o) => o.value === value);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleScrollOrResize = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      updatePosition();
    };

    const handleGlobalKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('keydown', handleGlobalKey, true);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('keydown', handleGlobalKey, true);
    };
  }, [open, updatePosition, value]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) {
      setSearch('');
      return;
    }
    if (isSearchable) {
      const id = window.requestAnimationFrame(() => searchInputRef.current?.focus());
      return () => window.cancelAnimationFrame(id);
    }
  }, [open, isSearchable]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex((prev) =>
      filteredOptions.length === 0 ? 0 : Math.min(prev, filteredOptions.length - 1)
    );
  }, [open, filteredOptions.length]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const item = listRef.current.querySelector<HTMLElement>(`[data-option-index="${activeIndex}"]`);
    item?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: ReactKeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredOptions.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % filteredOptions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredOptions.length === 0) return;
      setActiveIndex((prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredOptions[activeIndex];
      if (target) handleSelect(target.value);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  const sizeClasses =
    size === 'sm'
      ? 'px-3 py-2 text-sm gap-2 rounded-md'
      : 'px-2.5 py-1.5 text-xs gap-1.5 rounded-md font-medium';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((prev) => !prev);
        }}
        onKeyDown={handleKeyDown}
        className={`inline-flex items-center justify-between border transition-colors text-left bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50/70 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-700/80 dark:hover:border-neutral-600 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${sizeClasses} ${className}`}
      >
        <span className="truncate min-w-0 flex-1">
          {selectedOption ? (
            <span className="inline-flex items-center gap-1.5 truncate max-w-full">
              <span className="truncate">{selectedOption.label}</span>
              {selectedOption.meta && (
                <span className="font-mono tabular-nums text-[10px] text-slate-400 dark:text-neutral-500 shrink-0">
                  {selectedOption.meta}
                </span>
              )}
            </span>
          ) : (
            <span className="text-slate-400 dark:text-neutral-500">{placeholder}</span>
          )}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-neutral-500 transition-transform duration-150 ${
            open ? 'rotate-180 text-slate-600 dark:text-neutral-300' : ''
          }`}
        />
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleKeyDown}
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              minWidth: coords.minWidth,
              maxWidth: 'calc(100vw - 16px)',
              zIndex: 120,
            }}
            className={`bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg shadow-lg dark:shadow-black/50 overflow-hidden flex flex-col ${menuClassName}`}
          >
            {isSearchable && (
              <div className="p-2 border-b border-slate-100 dark:border-neutral-800 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setActiveIndex(0);
                    }}
                    placeholder="Filter options..."
                    aria-label="Filter dropdown options"
                    className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearch('');
                        searchInputRef.current?.focus();
                      }}
                      aria-label="Clear filter"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div
              ref={listRef}
              role="listbox"
              aria-label={ariaLabel}
              style={{ maxHeight: coords.maxHeight }}
              className="overflow-y-auto py-1"
            >
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-4 text-xs text-center text-slate-400 dark:text-neutral-500">
                  No matches found
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-option-index={idx}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(opt.value)}
                      className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-slate-100 text-slate-900 dark:bg-neutral-800 dark:text-neutral-100'
                          : 'text-slate-700 dark:text-neutral-300'
                      } ${isSelected ? 'font-semibold text-blue-700 dark:text-blue-400' : 'font-normal'}`}
                    >
                      <span className="truncate min-w-0 flex-1">{opt.label}</span>
                      <span className="flex items-center gap-2 shrink-0">
                        {opt.meta && (
                          <span className="font-mono tabular-nums text-[10px] text-slate-400 dark:text-neutral-500">
                            {opt.meta}
                          </span>
                        )}
                        <Check
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSelected ? 'opacity-100 text-blue-600 dark:text-blue-400' : 'opacity-0'
                          }`}
                        />
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
