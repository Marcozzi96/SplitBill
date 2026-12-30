import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { MoneyInput } from '@/components/MoneyInput'
import { formatEuro, resolveAmountToCents } from '@/lib/money'
import { useOpenCount, useRetained } from '@/lib/useRetained'
import { getApiErrorMessage } from '@/api/errors'
import { useCreatePayment, useForgiveDebt } from '@/api/hooks/balance'
import type { components } from '@/api/types'

type UserSettlementDTO = components['schemas']['UserSettlementDTO']
type SettlementDTO = components['schemas']['SettlementDTO']

export function GroupSettlementList({
  settlements,
  currentUserId,
  groupId,
  groupName,
  onPay,
}: {
  settlements: SettlementDTO[]
  currentUserId?: number
  groupId: number
  groupName: string
  onPay: (settlement: UserSettlementDTO) => void
}) {
  const [deletedSettlement, setDeletedSettlement] = useState<UserSettlementDTO | null>(null)

  if (settlements.length === 0) {
    return <p className="text-muted-foreground py-6 text-center">Quote bilanciate.</p>
  }

  const deletedBadge = (settlement: UserSettlementDTO | null) =>
    settlement && (
      <button
        type="button"
        aria-label="Utente eliminato"
        onClick={() => setDeletedSettlement(settlement)}
        className="text-destructive -my-3 inline-flex h-11 items-center justify-center px-2 align-middle"
      >
        <TriangleAlert className="size-4" aria-hidden />
      </button>
    )

  return (
    <div className="flex flex-col gap-2">
      {settlements.map((settlement, i) => {
        const debtorId = settlement.debtor?.userId
        const creditorId = settlement.creditor?.userId
        const isCurrentDebtor = debtorId === currentUserId
        const isCurrentCreditor = creditorId === currentUserId
        const deletedDebtor = settlement.debtor?.deleted
          ? {
              counterparty: settlement.debtor,
              amount: settlement.amount,
              direction: isCurrentCreditor ? ('CREDIT' as const) : ('DEBT' as const),
              groupId,
              groupName,
            }
          : null
        const deletedCreditor = settlement.creditor?.deleted
          ? {
              counterparty: settlement.creditor,
              amount: settlement.amount,
              direction: 'DEBT' as const,
              groupId,
              groupName,
            }
          : null

        return (
          <Card key={`${debtorId}-${creditorId}-${i}`}>
            <CardContent className="flex items-center justify-between gap-2 py-3">
              <p className="min-w-0 text-sm">
                {isCurrentCreditor ? (
                  <>
                    <span className="text-chart-2 font-medium">{settlement.debtor?.username}</span>
                    {deletedBadge(deletedDebtor)} ti deve{' '}
                    <span className="text-success font-medium">{formatEuro(settlement.amount)}</span>
                  </>
                ) : isCurrentDebtor ? (
                  <>
                    Devi{' '}
                    <span className="text-destructive font-medium">
                      {formatEuro(settlement.amount)}
                    </span>{' '}
                    a{' '}
                    <span className="text-chart-2 font-medium">{settlement.creditor?.username}</span>
                    {deletedBadge(deletedCreditor)}
                  </>
                ) : (
                  <>
                    <span className="text-chart-2 font-medium">{settlement.debtor?.username}</span>
                    {deletedBadge(deletedDebtor)} deve{' '}
                    <span className="text-destructive font-medium">
                      {formatEuro(settlement.amount)}
                    </span>{' '}
                    a{' '}
                    <span className="text-chart-2 font-medium">{settlement.creditor?.username}</span>
                    {deletedBadge(deletedCreditor)}
                  </>
                )}
              </p>
              {(isCurrentDebtor || isCurrentCreditor) && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    onPay({
                      counterparty: isCurrentDebtor
                        ? settlement.creditor
                        : settlement.debtor,
                      amount: settlement.amount,
                      direction: isCurrentDebtor ? 'DEBT' : 'CREDIT',
                      groupId,
                      groupName,
                    })
                  }
                >
                  Rimborsa
                </Button>
              )}
            </CardContent>
          </Card>
        )
      })}
      <DeletedUserDialog
        settlement={deletedSettlement}
        open={deletedSettlement != null}
        onOpenChange={(open) => {
          if (!open) setDeletedSettlement(null)
        }}
      />
    </div>
  )
}

function contextLabel(settlement: UserSettlementDTO): string {
  return settlement.groupName ? `gruppo: ${settlement.groupName}` : 'personale'
}

// "Chi deve a chi" dal punto di vista dell'utente: DEBT = devi soldi alla
// controparte, CREDIT = la controparte deve a te. In entrambi i casi puoi
// registrare il rimborso, effettuato nel primo caso e ricevuto nel secondo.
// Condiviso tra HomePage (globale) e GroupDetailPage (nel gruppo).
export function SettlementList({
  settlements,
  onPay,
}: {
  settlements: UserSettlementDTO[]
  onPay: (settlement: UserSettlementDTO) => void
}) {
  const [deletedSettlement, setDeletedSettlement] = useState<UserSettlementDTO | null>(null)
  const navigate = useNavigate()

  if (settlements.length === 0) {
    return <p className="text-muted-foreground py-6 text-center">Nessun debito o credito aperto.</p>
  }

  // Click su un settlement: se è di gruppo porta al gruppo, altrimenti al
  // dettaglio dell'amico (tranne controparti eliminate, che non hanno pagina).
  function goToContext(settlement: UserSettlementDTO) {
    if (settlement.groupId != null) {
      navigate(`/groups/${settlement.groupId}`)
    } else if (settlement.counterparty?.userId != null && !settlement.counterparty.deleted) {
      navigate(`/friends/${settlement.counterparty.userId}`)
    }
  }

  // Controparti con account eliminato: icona di avviso che apre il dialog
  // informativo (con l'azione "Dimentica il debito" se il debito è verso di me).
  const deletedBadge = (settlement: UserSettlementDTO) =>
    settlement.counterparty?.deleted === true && (
      <button
        type="button"
        aria-label="Utente eliminato"
        onClick={(e) => {
          e.stopPropagation()
          setDeletedSettlement(settlement)
        }}
        className="text-destructive -my-3 inline-flex h-11 items-center justify-center px-2 align-middle"
      >
        <TriangleAlert className="size-4" aria-hidden />
      </button>
    )

  return (
    <div className="flex flex-col gap-2">
      {settlements.map((settlement, i) => (
        <Card
          key={`${settlement.counterparty?.userId}-${settlement.groupId ?? 'personale'}-${i}`}
          role="button"
          tabIndex={0}
          onClick={() => goToContext(settlement)}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              goToContext(settlement)
            }
          }}
          className="group hover:bg-accent/50 cursor-pointer transition-colors"
        >
          <CardContent className="flex items-center justify-between gap-2 py-3">
            <div className="flex min-w-0 items-center gap-1">
              <span
                aria-hidden
                className="text-primary w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
              >
                &gt;
              </span>
              <div className="min-w-0">
              {settlement.direction === 'DEBT' ? (
                <p className="text-sm">
                  Devi{' '}
                  <span className="text-destructive font-medium">
                    {formatEuro(settlement.amount)}
                  </span>{' '}
                  a{' '}
                  <span className="text-chart-2 font-medium">
                    {settlement.counterparty?.username}
                  </span>
                  {deletedBadge(settlement)}
                </p>
              ) : (
                <p className="text-sm">
                  <span className="text-chart-2 font-medium">
                    {settlement.counterparty?.username}
                  </span>
                  {deletedBadge(settlement)} ti deve{' '}
                  <span className="text-success font-medium">
                    {formatEuro(settlement.amount)}
                  </span>
                </p>
              )}
              <p className="text-muted-foreground text-xs">
                {settlement.groupName ? (
                  <>
                    gruppo: <span className="text-warning">{settlement.groupName}</span>
                  </>
                ) : (
                  'personale'
                )}
              </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation()
                onPay(settlement)
              }}
            >
              Rimborsa
            </Button>
          </CardContent>
        </Card>
      ))}
      <DeletedUserDialog
        settlement={deletedSettlement}
        open={deletedSettlement != null}
        onOpenChange={(open) => {
          if (!open) setDeletedSettlement(null)
        }}
      />
    </div>
  )
}

// Dialog informativo per una controparte che ha eliminato l'account: le spese
// condivise restano visibili, ma non può più saldare. Se la direzione è CREDIT
// (l'eliminato deve soldi a me) il creditore può "dimenticare" l'intero debito:
// il backend lo estingue con un Payment automatico (400/404 → messaggio dal backend).
function DeletedUserDialog({
  settlement,
  open,
  onOpenChange,
}: {
  /** Settlement con controparte eliminata; null a dialog chiuso. Il contenuto
      resta montato durante l'animazione di chiusura (vedi useRetained). */
  settlement: UserSettlementDTO | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const active = useRetained(settlement)
  const openCount = useOpenCount(open)
  if (!active) return null
  return (
    <DeletedUserDialogContent
      key={openCount}
      settlement={active}
      open={open}
      onOpenChange={onOpenChange}
    />
  )
}

function DeletedUserDialogContent({
  settlement,
  open,
  onOpenChange,
}: {
  settlement: UserSettlementDTO
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const forgiveMutation = useForgiveDebt()
  const [error, setError] = useState<string | null>(null)

  function handleForgive() {
    setError(null)
    const payerId = settlement.counterparty?.userId
    if (payerId == null) {
      setError('Controparte non valida')
      return
    }
    forgiveMutation.mutate(
      { payerId, groupId: settlement.groupId ?? undefined },
      {
        onSuccess: () => {
          toast.success('Debito dimenticato')
          onOpenChange(false)
        },
        onError: (err) => setError(getApiErrorMessage(err)),
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Utente eliminato</DialogTitle>
          <DialogDescription>
            Questo utente ha eliminato il proprio account. Le spese condivise restano visibili, ma
            non può più saldare i debiti.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>{error && <FieldError>{error}</FieldError>}</DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Chiudi
          </Button>
          {settlement.direction === 'CREDIT' && (
            <Button
              variant="destructive"
              disabled={forgiveMutation.isPending}
              onClick={handleForgive}
            >
              Dimentica il debito
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Rimborso di un settlement: importo pre-compilato al massimo del debito.
// Il backend rifiuta con 409 se supera il debito effettivo: il messaggio
// arriva dal backend ed è mostrato nel dialog.
export function PaySettlementDialog({
  settlement,
  open,
  onOpenChange,
}: {
  /** Settlement da rimborsare; null a dialog chiuso. Il contenuto resta
      montato durante l'animazione di chiusura (vedi useRetained). */
  settlement: UserSettlementDTO | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const active = useRetained(settlement)
  const openCount = useOpenCount(open)
  if (!active) return null
  return (
    <PaySettlementDialogContent
      key={openCount}
      settlement={active}
      open={open}
      onOpenChange={onOpenChange}
    />
  )
}

function PaySettlementDialogContent({
  settlement,
  open,
  onOpenChange,
}: {
  settlement: UserSettlementDTO
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const payMutation = useCreatePayment()
  const isCredit = settlement.direction === 'CREDIT'
  const [amount, setAmount] = useState(
    (settlement.amount ?? 0).toFixed(2).replace('.', ','),
  )
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    const amountCents = resolveAmountToCents(amount)
    if (amountCents === null || amountCents <= 0) {
      setError('Inserisci un importo valido (es. 42,50)')
      return
    }
    const counterpartyId = settlement.counterparty?.userId
    if (counterpartyId == null) {
      setError('Controparte non valida')
      return
    }
    payMutation.mutate(
      {
        ...(isCredit
          ? { payerId: counterpartyId }
          : { payeeId: counterpartyId }),
        amount: amountCents / 100,
        groupId: settlement.groupId ?? undefined,
        notes: notes.trim() || undefined,
      },
      {
        onSuccess: () => {
          toast.success(
            isCredit ? 'Rimborso ricevuto registrato' : 'Rimborso registrato',
          )
          onOpenChange(false)
        },
        onError: (err) => setError(getApiErrorMessage(err)),
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isCredit
              ? `Registra rimborso da ${settlement.counterparty?.username}`
              : `Rimborsa ${settlement.counterparty?.username}`}
          </DialogTitle>
          <DialogDescription>
            {isCredit ? 'Credito' : 'Debito'} {contextLabel(settlement)}: massimo{' '}
            {formatEuro(settlement.amount)}.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <form id="paySettlementForm" onSubmit={handleSubmit}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="payAmount">Importo (€)</FieldLabel>
                <MoneyInput
                  id="payAmount"
                  required
                  value={amount}
                  onChange={setAmount}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="payNotes">Note</FieldLabel>
                <Input id="payNotes" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
              {error && <FieldError>{error}</FieldError>}
            </FieldGroup>
          </form>
        </DialogBody>
        <DialogFooter>
          <Button
            type="submit"
            form="paySettlementForm"
            className="w-full"
            disabled={payMutation.isPending}
          >
            {payMutation.isPending ? 'Invio in corso…' : 'Registra rimborso'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
