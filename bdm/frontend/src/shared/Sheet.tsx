import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
export function Sheet({
  title,
  subtitle,
  children,
  close,
  fullScreen = false,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  close: () => void
  fullScreen?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId=useId()
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={fullScreen ? 'full-sheet' : undefined}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="sheet">
        <header>
          <div>
            {subtitle&&<small>{subtitle}</small>}
            <h2 id={titleId}>{title}</h2>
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
