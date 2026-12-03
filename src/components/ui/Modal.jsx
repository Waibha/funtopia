import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export default function Modal({
  isOpen,
  onClose,
  title,
  children,
  size = 'md',
}) {
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.body.style.overflow = 'auto';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const sizeClasses = {
    sm: 'max-w-md',
    md: 'max-w-xl',
    lg: 'max-w-3xl',
  }[size] || 'max-w-xl';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-[#141210]/85 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      <div className={`relative w-full ${sizeClasses} z-10`}>
        <div className="mc-panel-obsidian overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b-4 border-[#141210] mc-texture-deepslate">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 bg-[#55FF55] animate-ping" />
              <h3 className="font-pixel text-sm text-[#FFD038] tracking-wider font-bold">
                {title}
              </h3>
            </div>
            <button
              onClick={onClose}
              className="mc-btn-stone p-1.5"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 max-h-[75vh] overflow-y-auto">{children}</div>
        </div>
      </div>
    </div>
  );
}
