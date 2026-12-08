import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field'
import BillForm, { type BillFormValues } from '@/components/BillForm'
import { getApiErrorMessage } from '@/api/errors'
import { useDeleteBill, useUpdateBill, useCreateBill } from '@/api/hooks/bills'
import { useOpenCount, useRetained } from '@/lib/useRetained'
import type { components } from '@/api/types'

type BillDTO = components['schemas']['BillDTO']
type GroupMemberDTO = components['schemas']['GroupMemberDTO']

// Dialog condivisi tra dettaglio gruppo e dettaglio amico (spese personali).
// Creazione e modifica usano lo stesso modale con lo stesso BillForm.

// Nuova spesa: dal dettaglio gruppo (con groupId) o dal dettaglio amico
// (senza groupId, spesa personale).
export function CreateBillDialog({
  members,
  groupId,
  personal,
  open,
  onOpenChange,
}: {
  members: GroupMemberDTO[]
  /** Se assente, la spesa è personale (tra amici). */
  groupId?: number
  /** Se true, i partecipanti sono fissi e non deselezionabili. */
  personal?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const createMutation = useCreateBill()
  const [error, setError] = useState<string | null>(null)

  function handleSubmit(values: BillFormValues) {
    setError(null)
    createMutation.mutate(
      {
        groupId,
        description: values.description,
        notes: values.notes,
        amount: values.amountCents / 100,
        buyerId: values.buyerId,
        shoppingItemIds: values.shoppingItemIds,
        shares: Object.fromEntries(
          Object.entries(values.sharesCents).map(([userId, cents]) => [
            userId,
            cents / 100,
          ]),
        ),
      },
      {
        onSuccess: () => {
          toast.success('Spesa creata')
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
          <DialogTitle>Nuova spesa</DialogTitle>
          <DialogDescription>
            Inserisci descrizione, importo, chi ha pagato e la ripartizione.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <BillForm
            members={members}
            groupId={groupId}
            personal={personal}
            formId="create-bill-form"
            submitLabel="Crea spesa"
            isPending={createMutation.isPending}
            error={error}
            onSubmit={handleSubmit}
          />
        </DialogBody>
        <DialogFooter>
          <Button
            type="submit"
            form="create-bill-form"
            className="w-full"
            disabled={createMutation.isPending}
          >
            {createMutation.isPending ? 'Salvataggio in corso…' : 'Crea spesa'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Modifica spesa: qualsiasi membro attivo del gruppo; per le spese personali
// chiunque sia coinvolto (buyer o debitore).
export function EditBillDialog({
  bill,
  members,
  personal,
  open,
  onOpenChange,
}: {
  /** Spesa da modificare; null a dialog chiuso. Il contenuto resta montato
      durante l'animazione di chiusura (vedi useRetained). */
  bill: BillDTO | null
  members: GroupMemberDTO[]
  /** Se true, i partecipanti sono fissi e non deselezionabili. */
  personal?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const active = useRetained(bill)
  const openCount = useOpenCount(open)
  if (!active) return null
  return (
    <EditBillDialogContent
      key={openCount}
      bill={active}
      members={members}
      personal={personal}
      open={open}
      onOpenChange={onOpenChange}
    />
  )
}

function EditBillDialogContent({
  bill,
  members,
  personal,
  open,
  onOpenChange,
}: {
  bill: BillDTO
  members: GroupMemberDTO[]
  personal?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const updateMutation = useUpdateBill(bill.billId!)
  const [error, setError] = useState<string | null>(null)
  const additionalParticipants = personal
    ? (bill.participants ?? [])
    : (bill.formerParticipants ?? [])
  const formMembers = [
    ...members,
    ...additionalParticipants.filter(
      (participant) =>
        !members.some((member) => member.userId === participant.userId),
    ),
  ]

  function handleSubmit(values: BillFormValues) {
    setError(null)
    updateMutation.mutate(
      {
        description: values.description,
        notes: values.notes,
        amount: values.amountCents / 100,
        buyerId: values.buyerId,
        shares: Object.fromEntries(
          Object.entries(values.sharesCents).map(([userId, cents]) => [
            userId,
            cents / 100,
          ]),
        ),
      },
      {
        onSuccess: () => {
          toast.success('Spesa aggiornata')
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
          <DialogTitle>Modifica spesa</DialogTitle>
          <DialogDescription>
            {(bill.formerParticipants?.length ?? 0) > 0
              ? 'Aggiorna descrizione e note; i dati economici sono bloccati perché coinvolgono ex membri.'
              : 'Aggiorna descrizione, importo, note e ripartizione della spesa.'}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <BillForm
            members={formMembers}
            bill={bill}
            personal={personal}
            formId="edit-bill-form"
            submitLabel="Salva"
            isPending={updateMutation.isPending}
            error={error}
            onSubmit={handleSubmit}
          />
        </DialogBody>
        <DialogFooter>
          <Button
            type="submit"
            form="edit-bill-form"
            className="w-full"
            disabled={updateMutation.isPending}
          >
            {updateMutation.isPending ? 'Salvataggio in corso…' : 'Salva'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Eliminazione spesa: membri del gruppo / coinvolti; bloccata se coinvolge ex membri.
export function DeleteBillDialog({
  bill,
  open,
  onOpenChange,
}: {
  /** Spesa da eliminare; null a dialog chiuso. Il contenuto resta montato
      durante l'animazione di chiusura (vedi useRetained). */
  bill: BillDTO | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const active = useRetained(bill)
  const openCount = useOpenCount(open)
  if (!active) return null
  return (
    <DeleteBillDialogContent
      key={openCount}
      bill={active}
      open={open}
      onOpenChange={onOpenChange}
    />
  )
}

function DeleteBillDialogContent({
  bill,
  open,
  onOpenChange,
}: {
  bill: BillDTO
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const deleteMutation = useDeleteBill()
  const [error, setError] = useState<string | null>(null)
  const deletionLocked = (bill.formerParticipants?.length ?? 0) > 0

  function handleDelete() {
    if (deletionLocked) return
    setError(null)
    deleteMutation.mutate(bill.billId!, {
      onSuccess: () => {
        toast.success('Spesa eliminata')
        onOpenChange(false)
      },
      onError: (err) => setError(getApiErrorMessage(err)),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Elimina spesa</DialogTitle>
          <DialogDescription>
            {deletionLocked
              ? 'Non puoi eliminare questa spesa perché cambierebbe i saldi già trasferiti degli ex membri.'
              : `Eliminare "${bill.description}"? L'operazione è definitiva.`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>{error && <FieldError>{error}</FieldError>}</DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Annulla
          </Button>
          <Button
            variant="destructive"
            disabled={deleteMutation.isPending || deletionLocked}
            onClick={handleDelete}
          >
            Elimina
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
