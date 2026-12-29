import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
export function Sheet({
  title,
  subtitle,
  children,
  close,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="sheet">
        <header>
          <div>
            <small>{subtitle}</small>
            <h2>{title}</h2>
          </div>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
