import { useRef } from 'react';

type Outside = { target: EventTarget | null; detail: { originalEvent: Event }; preventDefault: () => void };

const keepForCall = (event: Outside) => {
  const { target } = event.detail.originalEvent;
  if (target instanceof Element && target.closest('[data-over-dialogs]')) event.preventDefault();
};

export function useDialogManners() {
  const opener = useRef<Element>(null);
  return {
    onInteractOutside: keepForCall,
    onOpenAutoFocus: () => { opener.current = document.activeElement; },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
    },
  };
}
