import { useState, type FormEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectItem } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { MoneyInput } from '@/components/MoneyInput'
import {
  centsToAmountInput,
  formatEuro,
  resolveAmountToCents,
  splitEqually,
} from '@/lib/money'
import { cn } from '@/lib/utils'
import { useAuth } from '@/auth/auth-context'
import { useGroupShoppingItems } from '@/api/hooks/shopping'
import type { components } from '@/api/types'

type GroupMemberDTO = components['schemas']['GroupMemberDTO']
type BillDTO = components['schemas']['BillDTO']

export interface BillFormValues {
  description: string
  notes: string
  amountCents: number
  /** Chi ha pagato (default: utente corrente) */
  buyerId: number
  /** userId -> quota in centesimi; in gruppo sono esclusi i membri deselezionati o con quota zero/vuota, nelle spese personali sono incluse entrambe le voci (anche a 0) */
  sharesCents: Record<number, number>
  /** Articoli della lista spesa marcati come acquistati con questa spesa */
  shoppingItemIds: number[]
}

// Ricostruisce le quote (positive, in centesimi) dalle transazioni della spesa.
// Le transazioni sono con segno: il buyer ha il CREDITO (+, somma dei debiti
// altrui), i debitori il DEBITO (-). La quota del buyer si ricava per
// differenza: importo totale - credito.
function initialSharesCents(bill: BillDTO): Record<number, number> {
  const buyerId = bill.buyer?.userId
  const billCents = Math.round((bill.amount ?? 0) * 100)
  const result: Record<number, number> = {}
  for (const t of bill.transactions ?? []) {
    if (t.userId == null || t.amount == null) continue
    const cents = Math.round(t.amount * 100)
    const quotaCents = t.userId === buyerId ? billCents - cents : -cents
    if (quotaCents > 0) result[t.userId] = quotaCents
  }
  return result
}

// Form condiviso tra creazione e modifica (modali in dettaglio gruppo/amico).
// Ogni membro ha una checkbox: solo i partecipanti selezionati entrano nella
// ripartizione (default: tutti; in modifica, chi ha già una quota).
// Il buyer può essere tra i debitori.
export default function BillForm({
  members,
  bill,
  groupId,
  personal,
  formId,
  submitLabel,
  isPending,
  error,
  onSubmit,
}: {
  members: GroupMemberDTO[]
  /** Se presente, il form è in modifica e viene precompilato dalla spesa. */
  bill?: BillDTO
  /** Solo in creazione: mostra la sezione "Articoli acquistati" del gruppo. */
  groupId?: number
  /** Se true, la spesa è personale (tra amici): i partecipanti sono fissi e non
      deselezionabili. */
  personal?: boolean
  /** Se presente, il bottone submit NON è renderizzato qui: lo fornisce il
      DialogFooter del chiamante con form={formId} (footer fisso, fuori dallo
      scroll). Senza formId il bottone resta in coda al form (uso standalone). */
  formId?: string
  submitLabel: string
  isPending: boolean
  error?: string | null
  onSubmit: (values: BillFormValues) => void
}) {
  const { user } = useAuth()
  // Nel dettaglio amico i due partecipanti restano fissi; le spese personali
  // con più partecipanti usano le checkbox come quelle di gruppo.
  const lockedSelection = personal === true && members.length <= 2
  const economicFieldsLocked = (bill?.formerParticipants?.length ?? 0) > 0
  const [description, setDescription] = useState(bill?.description ?? '')
  const [notes, setNotes] = useState(bill?.notes ?? '')
  const [amount, setAmount] = useState(
    bill?.amount != null
      ? centsToAmountInput(Math.round(bill.amount * 100))
      : '',
  )
  const [shares, setShares] = useState<Record<number, string>>(() => {
    const initial: Record<number, string> = {}
    for (const [userId, cents] of Object.entries(
      bill ? initialSharesCents(bill) : {},
    )) {
      initial[Number(userId)] = centsToAmountInput(cents)
    }
    return initial
  })
  // Membri con account eliminato: non possono essere aggiunti a nuove spese.
  // In modifica restano selezionabili solo se hanno già una quota nella spesa
  // (il backend accetta i deleted preesistenti); il buyer attuale resta
  // comunque selezionabile in "Pagato da" (vedi buyerOptions).
  const preexistingShareIds = new Set(
    bill ? Object.keys(initialSharesCents(bill)).map(Number) : [],
  )
  const isLocked = (m: GroupMemberDTO) =>
    m.deleted === true && !preexistingShareIds.has(m.userId!)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => {
    if (bill) {
      // In modifica sono preselezionati i partecipanti con quota > 0.
      const withShare = new Set(
        Object.keys(initialSharesCents(bill)).map(Number),
      )
      if (withShare.size > 0) return withShare
    }
    return new Set(members.filter((m) => !isLocked(m)).map((m) => m.userId!))
  })
  // In spese personali i partecipanti sono sempre selezionati, indipendentemente
  // dallo stato della checkbox.
  const activeSelectedIds = lockedSelection
    ? new Set(members.filter((m) => !isLocked(m)).map((m) => m.userId!))
    : selectedIds
  const [localError, setLocalError] = useState<string | null>(null)
  // Chi ha pagato: default l'utente corrente (in modifica, il buyer della spesa).
  const [buyerId, setBuyerId] = useState<number | null>(
    bill?.buyer?.userId ?? user?.userId ?? null,
  )
  // Articoli della lista spesa spuntati come acquistati con questa spesa.
  const [selectedItemIds, setSelectedItemIds] = useState<Set<number>>(new Set())

  function toggleItem(itemId: number) {
    setSelectedItemIds((prev) => {
      const next = new Set(prev)
      if (next.has(itemId)) next.delete(itemId)
      else next.add(itemId)
      return next
    })
  }

  const amountCents = resolveAmountToCents(amount)
  // Solo i partecipanti selezionati entrano nel conteggio delle quote.
  const parsedShares = members
    .filter((m) => activeSelectedIds.has(m.userId!))
    .map((m) => ({
      userId: m.userId!,
      cents: resolveAmountToCents(shares[m.userId!] ?? ''),
      raw: shares[m.userId!] ?? '',
    }))
  const sumCents = parsedShares.reduce((sum, s) => sum + (s.cents ?? 0), 0)

  // "Pagato da": scegli tra i partecipanti selezionati; il buyer resta
  // selezionabile anche se senza quota (es. ha pagato tutto per un altro).
  const buyerOptions = members.filter(
    (m) => activeSelectedIds.has(m.userId!) || m.userId === buyerId,
  )

  function toggleMember(userId: number) {
    if (lockedSelection) return
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(userId)) next.delete(userId)
      else next.add(userId)
      return next
    })
  }

  function handleSplitEqually() {
    if (amountCents === null || amountCents <= 0) {
      setLocalError('Inserisci prima un importo valido')
      return
    }
    if (activeSelectedIds.size === 0) {
      setLocalError('Seleziona almeno un partecipante')
      return
    }
    setLocalError(null)
    const selectedMembers = members.filter((m) =>
      activeSelectedIds.has(m.userId!),
    )
    const parts = splitEqually(amountCents, selectedMembers.length)
    const next: Record<number, string> = {}
    selectedMembers.forEach((m, i) => {
      next[m.userId!] = centsToAmountInput(parts[i])
    })
    setShares(next)
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setLocalError(null)

    if (!description.trim()) {
      setLocalError('Inserisci una descrizione')
      return
    }
    if (amountCents === null || amountCents <= 0) {
      setLocalError('Inserisci un importo valido (es. 42,50)')
      return
    }
    if (activeSelectedIds.size === 0) {
      setLocalError('Seleziona almeno un partecipante')
      return
    }
    if (buyerId == null) {
      setLocalError('Seleziona chi ha pagato')
      return
    }
    if (personal && new Set([...activeSelectedIds, buyerId]).size < 2) {
      setLocalError('Seleziona almeno due partecipanti')
      return
    }
    if (parsedShares.some((s) => s.raw.trim() !== '' && s.cents === null)) {
      setLocalError('Controlla le quote: ci sono valori non validi')
      return
    }
    // Regola del backend: la somma delle quote deve pareggiare esattamente l'importo.
    if (sumCents !== amountCents) {
      setLocalError(
        `La somma delle quote (${formatEuro(sumCents / 100)}) non pareggia l'importo (${formatEuro(amountCents / 100)})`,
      )
      return
    }

    const sharesCents: Record<number, number> = {}
    for (const s of parsedShares) {
      if (personal) {
        // Spese personali: inviamo anche le quote zero selezionate, così tutti
        // i partecipanti restano espliciti nel payload (il buyer è comunque implicito).
        sharesCents[s.userId] = s.cents ?? 0
      } else if (s.cents !== null && s.cents > 0) {
        sharesCents[s.userId] = s.cents
      }
    }
    onSubmit({
      description: description.trim(),
      notes: notes.trim(),
      amountCents,
      buyerId,
      sharesCents,
      shoppingItemIds: [...selectedItemIds],
    })
  }

  const remainingCents = amountCents !== null ? amountCents - sumCents : null

  return (
    <form id={formId} onSubmit={handleSubmit}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="billDescription">Descrizione</FieldLabel>
          <Input
            id="billDescription"
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        {economicFieldsLocked && (
          <p className="bg-muted/60 text-muted-foreground rounded-lg p-3 text-sm">
            La spesa coinvolge ex membri: puoi modificare solo descrizione e
            note.
          </p>
        )}
        <Field>
          <FieldLabel htmlFor="billAmount">Importo (€)</FieldLabel>
          <MoneyInput
            id="billAmount"
            required
            placeholder="0,00"
            value={amount}
            onChange={setAmount}
            disabled={economicFieldsLocked}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="billNotes">Note</FieldLabel>
          <Input
            id="billNotes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="billBuyer">Pagato da</FieldLabel>
          <Select
            id="billBuyer"
            value={buyerId != null ? String(buyerId) : ''}
            onValueChange={(value) => setBuyerId(Number(value))}
            disabled={economicFieldsLocked}
          >
            {buyerOptions.map((m) => (
              <SelectItem key={m.userId} value={String(m.userId)}>
                {m.username}
                {m.userId === user?.userId ? ' (Tu)' : ''}
              </SelectItem>
            ))}
          </Select>
        </Field>

        <Field>
          <div className="flex items-center justify-between">
            <FieldLabel>Ripartizione</FieldLabel>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleSplitEqually}
              disabled={economicFieldsLocked}
            >
              <span aria-hidden className="text-muted-foreground">
                ÷
              </span>
              Dividi equamente
            </Button>
          </div>
          <div className="flex max-h-48 flex-col gap-2 overflow-y-auto pr-1">
            {members.map((member) => {
              const selected = activeSelectedIds.has(member.userId!)
              const locked = isLocked(member)
              return (
                <div key={member.userId} className="flex items-center gap-2">
                  <label
                    className={cn(
                      'flex min-h-11 min-w-0 items-center gap-2',
                      locked || lockedSelection || economicFieldsLocked
                        ? 'cursor-not-allowed opacity-60'
                        : 'cursor-pointer',
                    )}
                  >
                    <Checkbox
                      checked={selected}
                      disabled={
                        locked || lockedSelection || economicFieldsLocked
                      }
                      onChange={() => toggleMember(member.userId!)}
                      aria-label={`Partecipa ${member.username}`}
                    />
                    <span className="min-w-0 truncate text-sm">
                      {member.username}
                      {member.userId === user?.userId && ' (Tu)'}
                    </span>
                  </label>
                  {/* Riga da registro contabile: i puntini collegano nome e quota. */}
                  <span
                    aria-hidden
                    className="border-border min-w-3 flex-1 border-b border-dotted"
                  />
                  <MoneyInput
                    wrapperClassName="shrink-0"
                    className="w-28 text-right"
                    placeholder="0,00"
                    aria-label={`Quota ${member.username}`}
                    disabled={!selected || economicFieldsLocked}
                    value={shares[member.userId!] ?? ''}
                    onChange={(v) =>
                      setShares((prev) => ({ ...prev, [member.userId!]: v }))
                    }
                  />
                </div>
              )
            })}
          </div>
          {remainingCents !== null && (
            // Status line: verde (con glow fosforo in scuro) quando le quote
            // pareggiano, rossa quando manca o avanza qualcosa.
            <p
              className={cn(
                'text-sm',
                remainingCents === 0
                  ? 'text-success crt-glow'
                  : 'text-destructive',
              )}
            >
              {remainingCents === 0
                ? '✓ Quote bilanciate'
                : remainingCents > 0
                  ? `! Mancano ${formatEuro(remainingCents / 100)} da assegnare`
                  : `! ${formatEuro(-remainingCents / 100)} in eccesso`}
            </p>
          )}
        </Field>

        {/* Solo in creazione di una spesa di gruppo: spunta gli articoli della
            lista spesa acquistati con questa spesa. */}
        {groupId != null && !bill && (
          <ShoppingItemsField
            groupId={groupId}
            selectedIds={selectedItemIds}
            onToggle={toggleItem}
          />
        )}

        {(localError ?? error) && (
          <FieldError>{localError ?? error}</FieldError>
        )}
        {/* Con formId il bottone submit sta nel DialogFooter del chiamante. */}
        {formId == null && (
          <Button type="submit" className="w-full" disabled={isPending}>
            {isPending ? 'Salvataggio in corso…' : submitLabel}
          </Button>
        )}
      </FieldGroup>
    </form>
  )
}

// Sezione "Articoli acquistati": elenca gli articoli ancora da comprare del
// gruppo (query propria, così BillForm resta usabile senza groupId). Se la
// lista è vuota la sezione non si mostra.
function ShoppingItemsField({
  groupId,
  selectedIds,
  onToggle,
}: {
  groupId: number
  selectedIds: Set<number>
  onToggle: (itemId: number) => void
}) {
  const itemsQuery = useGroupShoppingItems(groupId, 0, true, 100)

  if (itemsQuery.isPending) {
    return (
      <div className="flex justify-center py-2">
        <LoaderCircle className="text-muted-foreground size-5 animate-spin" />
      </div>
    )
  }

  const items = itemsQuery.data?.content ?? []
  if (itemsQuery.isError || items.length === 0) return null

  return (
    <Field>
      <FieldLabel>Articoli acquistati</FieldLabel>
      <div className="flex max-h-48 flex-col gap-2 overflow-y-auto pr-1">
        {items.map((item) => (
          <label
            key={item.itemId}
            className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2"
          >
            <Checkbox
              checked={selectedIds.has(item.itemId!)}
              onChange={() => onToggle(item.itemId!)}
              aria-label={`Acquistato ${item.name}`}
            />
            <span className="min-w-0">
              <span className="block truncate text-sm">{item.name}</span>
              {item.note && (
                <span className="text-muted-foreground block truncate text-xs">
                  {item.note}
                </span>
              )}
            </span>
          </label>
        ))}
      </div>
    </Field>
  )
}
