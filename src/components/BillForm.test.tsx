import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import BillForm, { type BillFormValues } from './BillForm'
import { AuthContext, type AuthContextValue } from '@/auth/auth-context'
import { api } from '@/api/client'
import type { components } from '@/api/types'

vi.mock('@/api/client', () => ({
  TOKEN_KEY: 'splitbill_token',
  api: {
    post: vi.fn(),
    get: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}))

const mockedGet = vi.mocked(api.get)

type GroupMemberDTO = components['schemas']['GroupMemberDTO']
type BillDTO = components['schemas']['BillDTO']

const members: GroupMemberDTO[] = [
  { userId: 1, username: 'mario', email: 'mario@example.com' },
  { userId: 2, username: 'luigi', email: 'luigi@example.com' },
  { userId: 3, username: 'anna', email: 'anna@example.com' },
]

// Membro con account eliminato (anonimizzato dal backend).
const membersWithDeleted: GroupMemberDTO[] = [
  ...members,
  { userId: 4, username: 'UtenteEliminato', deleted: true },
]

const authValue: AuthContextValue = {
  user: { userId: 1, username: 'mario', email: 'mario@example.com' },
  token: 'token',
  isLoading: false,
  isError: false,
  retryFetchUser: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
}

function renderForm(
  props: {
    bill?: BillDTO
    members?: GroupMemberDTO[]
    groupId?: number
    personal?: boolean
    onSubmit?: (values: BillFormValues) => void
  } = {},
) {
  const onSubmit = props.onSubmit ?? vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthContext.Provider value={authValue}>
        <BillForm
          members={props.members ?? members}
          bill={props.bill}
          groupId={props.groupId}
          personal={props.personal}
          submitLabel="Crea spesa"
          isPending={false}
          onSubmit={onSubmit}
        />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return onSubmit
}

function submit() {
  fireEvent.submit(document.querySelector('form')!)
}

describe('BillForm', () => {
  it('di default tutti i partecipanti sono selezionati', () => {
    renderForm()

    expect(screen.getByLabelText('Partecipa mario')).toHaveProperty(
      'checked',
      true,
    )
    expect(screen.getByLabelText('Partecipa luigi')).toHaveProperty(
      'checked',
      true,
    )
    expect(screen.getByLabelText('Partecipa anna')).toHaveProperty(
      'checked',
      true,
    )
  })

  it('in spesa personale consente di deselezionare il buyer dalla ripartizione', () => {
    renderForm({ members: members.slice(0, 2), personal: true })

    const mario = screen.getByLabelText('Partecipa mario')
    const luigi = screen.getByLabelText('Partecipa luigi')
    expect(mario).toHaveProperty('checked', true)
    expect(luigi).toHaveProperty('checked', true)
    expect(mario).toHaveProperty('disabled', false)
    expect(luigi).toHaveProperty('disabled', false)

    fireEvent.click(mario)
    expect(mario).toHaveProperty('checked', false)
    expect(luigi).toHaveProperty('checked', true)
  })

  it('in spesa personale multipla consente di deselezionare i partecipanti', () => {
    renderForm({ personal: true })

    const anna = screen.getByLabelText('Partecipa anna')
    expect(anna).toHaveProperty('disabled', false)
    fireEvent.click(anna)
    expect(anna).toHaveProperty('checked', false)
  })

  it('in spesa personale include nel payload anche il partecipante con quota 0', () => {
    const onSubmit = renderForm({
      members: members.slice(0, 2),
      personal: true,
    })

    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Pizza' },
    })
    fireEvent.change(screen.getByLabelText('Importo (€)'), {
      target: { value: '20' },
    })
    // Solo l'amico è debitore: il buyer (io) ha quota 0.
    fireEvent.change(screen.getByLabelText('Quota luigi'), {
      target: { value: '20' },
    })
    submit()

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        sharesCents: { 1: 0, 2: 2000 },
      }),
    )
  })

  it('in spesa personale omette il buyer deselezionato e assegna tutto all’altro', () => {
    const onSubmit = renderForm({
      members: members.slice(0, 2),
      personal: true,
    })

    fireEvent.click(screen.getByLabelText('Partecipa mario'))
    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Pizza' },
    })
    fireEvent.change(screen.getByLabelText('Importo (€)'), {
      target: { value: '20' },
    })
    fireEvent.change(screen.getByLabelText('Quota luigi'), {
      target: { value: '20' },
    })
    submit()

    expect(onSubmit).toHaveBeenCalledWith({
      description: 'Pizza',
      notes: '',
      amountCents: 2000,
      buyerId: 1,
      sharesCents: { 2: 2000 },
      shoppingItemIds: [],
    })
  })

  it('in gruppo consente di scegliere come buyer un membro senza quota', () => {
    const onSubmit = renderForm()

    // Luigi sarà solamente il buyer; Anna non partecipa alla spesa.
    fireEvent.click(screen.getByLabelText('Partecipa luigi'))
    fireEvent.click(screen.getByLabelText('Partecipa anna'))
    fireEvent.click(screen.getByLabelText('Pagato da'))
    const luigiOption = screen.getByRole('option', { name: 'luigi' })
    fireEvent.pointerDown(luigiOption)
    fireEvent.click(luigiOption)

    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Pizza' },
    })
    fireEvent.change(screen.getByLabelText('Importo (€)'), {
      target: { value: '10' },
    })
    fireEvent.change(screen.getByLabelText('Quota mario'), {
      target: { value: '10' },
    })
    submit()

    expect(onSubmit).toHaveBeenCalledWith({
      description: 'Pizza',
      notes: '',
      amountCents: 1000,
      buyerId: 2,
      sharesCents: { 1: 1000 },
      shoppingItemIds: [],
    })
  })

  it('in spesa personale richiede un debitore diverso dal buyer', () => {
    const onSubmit = renderForm({
      members: members.slice(0, 2),
      personal: true,
    })

    fireEvent.click(screen.getByLabelText('Partecipa luigi'))
    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Pizza' },
    })
    fireEvent.change(screen.getByLabelText('Importo (€)'), {
      target: { value: '20' },
    })
    fireEvent.change(screen.getByLabelText('Quota mario'), {
      target: { value: '20' },
    })
    submit()

    expect(screen.getByText('Seleziona almeno due partecipanti')).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('"Dividi equamente" divide solo tra i selezionati', () => {
    renderForm()

    fireEvent.change(screen.getByLabelText('Importo (€)'), {
      target: { value: '10' },
    })
    fireEvent.click(screen.getByLabelText('Partecipa anna'))
    fireEvent.click(screen.getByRole('button', { name: 'Dividi equamente' }))

    expect(screen.getByLabelText('Quota mario')).toHaveProperty('value', '5,00')
    expect(screen.getByLabelText('Quota luigi')).toHaveProperty('value', '5,00')
    // La quota del deselezionato resta vuota e disabilitata.
    expect(screen.getByLabelText('Quota anna')).toHaveProperty('value', '')
    expect(screen.getByLabelText('Quota anna')).toHaveProperty('disabled', true)
  })

  it('la somma delle quote conta solo i selezionati: i deselezionati sono esclusi', () => {
    const onSubmit = renderForm()

    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Pizza' },
    })
    fireEvent.change(screen.getByLabelText('Importo (€)'), {
      target: { value: '10' },
    })
    // Quota "sporca" su anna, poi la deseleziono: non deve contare.
    fireEvent.change(screen.getByLabelText('Quota anna'), {
      target: { value: '8' },
    })
    fireEvent.click(screen.getByLabelText('Partecipa anna'))
    fireEvent.click(screen.getByLabelText('Partecipa luigi'))
    fireEvent.change(screen.getByLabelText('Quota mario'), {
      target: { value: '10' },
    })
    submit()

    expect(onSubmit).toHaveBeenCalledWith({
      description: 'Pizza',
      notes: '',
      amountCents: 1000,
      buyerId: 1,
      sharesCents: { 1: 1000 },
      shoppingItemIds: [],
    })
  })

  it('blocca l’invio se la somma delle quote dei selezionati non pareggia', () => {
    const onSubmit = renderForm()

    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Pizza' },
    })
    fireEvent.change(screen.getByLabelText('Importo (€)'), {
      target: { value: '10' },
    })
    fireEvent.change(screen.getByLabelText('Quota mario'), {
      target: { value: '4' },
    })
    submit()

    expect(screen.getByText(/non pareggia l'importo/)).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('richiede almeno un partecipante', () => {
    const onSubmit = renderForm()

    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Pizza' },
    })
    fireEvent.change(screen.getByLabelText('Importo (€)'), {
      target: { value: '10' },
    })
    for (const name of ['mario', 'luigi', 'anna']) {
      fireEvent.click(screen.getByLabelText(`Partecipa ${name}`))
    }
    submit()

    expect(screen.getByText('Seleziona almeno un partecipante')).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('in modifica preseleziona solo i membri con quota', () => {
    // Spesa da 10€ pagata da mario, tutta a carico di luigi:
    // il credito del buyer pareggia l'importo → quota del buyer = 0.
    const bill: BillDTO = {
      billId: 1,
      description: 'Cinema',
      amount: 10,
      notes: '',
      buyer: { userId: 1, username: 'mario' },
      transactions: [
        { userId: 2, amount: -10 },
        { userId: 1, amount: 10 },
      ],
    }
    renderForm({ bill })

    expect(screen.getByLabelText('Partecipa luigi')).toHaveProperty(
      'checked',
      true,
    )
    expect(screen.getByLabelText('Partecipa mario')).toHaveProperty(
      'checked',
      false,
    )
    expect(screen.getByLabelText('Partecipa anna')).toHaveProperty(
      'checked',
      false,
    )
    // Il buyer resta selezionabile in "Pagato da" anche senza quota.
    expect(screen.getByLabelText('Pagato da').textContent).toContain(
      'mario (Tu)',
    )
  })

  it('in creazione un membro eliminato non è selezionabile né tra i "Pagato da"', () => {
    renderForm({ members: membersWithDeleted })

    const checkbox = screen.getByLabelText('Partecipa UtenteEliminato')
    expect(checkbox).toHaveProperty('checked', false)
    expect(checkbox).toHaveProperty('disabled', true)
    // Gli altri membri restano selezionati di default.
    expect(screen.getByLabelText('Partecipa mario')).toHaveProperty(
      'checked',
      true,
    )
    // Escluso dalle opzioni "Pagato da".
    fireEvent.click(screen.getByLabelText('Pagato da'))
    expect(screen.queryByRole('option', { name: /UtenteEliminato/ })).toBeNull()
    expect(screen.getByRole('option', { name: 'mario (Tu)' })).toBeTruthy()
  })

  it('accetta espressioni nell’importo e le valuta al submit', () => {
    const onSubmit = renderForm()

    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Pizza' },
    })
    fireEvent.change(screen.getByLabelText('Importo (€)'), {
      target: { value: '10 + 2,50' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Dividi equamente' }))
    submit()

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ amountCents: 1250 }),
    )
  })

  it('il tastierino custom digita nell’importo al focus', () => {
    renderForm()

    fireEvent.focus(screen.getByLabelText('Importo (€)'))
    fireEvent.click(screen.getByRole('button', { name: '4' }))
    fireEvent.click(screen.getByRole('button', { name: '2' }))
    fireEvent.click(screen.getByRole('button', { name: 'Virgola' }))
    fireEvent.click(screen.getByRole('button', { name: '5' }))

    expect(screen.getByLabelText('Importo (€)')).toHaveProperty('value', '42,5')
  })

  it('"=" del tastierino risolve l’espressione nel campo importo', () => {
    renderForm()

    const amount = screen.getByLabelText('Importo (€)')
    fireEvent.focus(amount)
    fireEvent.change(amount, { target: { value: '12,50 + 3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Uguale' }))

    expect(amount).toHaveProperty('value', '15,50')
  })

  it('con ex membri blocca i dati economici e invia le quote originali', () => {
    const bill: BillDTO = {
      billId: 3,
      description: 'Cena',
      amount: 10,
      notes: 'note originali',
      buyer: { userId: 1, username: 'mario' },
      formerParticipants: [{ userId: 2, username: 'luigi' }],
      transactions: [
        { userId: 2, amount: -10 },
        { userId: 1, amount: 10 },
      ],
    }
    const onSubmit = renderForm({ bill })

    expect(
      screen.getByText(/puoi modificare solo descrizione e note/),
    ).toBeTruthy()
    expect(screen.getByLabelText('Importo (€)')).toHaveProperty(
      'disabled',
      true,
    )
    expect(screen.getByLabelText('Pagato da')).toHaveProperty('disabled', true)
    expect(screen.getByLabelText('Partecipa luigi')).toHaveProperty(
      'disabled',
      true,
    )
    expect(screen.getByLabelText('Quota luigi')).toHaveProperty(
      'disabled',
      true,
    )
    expect(
      screen.getByRole('button', { name: 'Dividi equamente' }),
    ).toHaveProperty('disabled', true)

    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Cena aggiornata' },
    })
    fireEvent.change(screen.getByLabelText('Note'), {
      target: { value: 'nuove note' },
    })
    submit()

    expect(onSubmit).toHaveBeenCalledWith({
      description: 'Cena aggiornata',
      notes: 'nuove note',
      amountCents: 1000,
      buyerId: 1,
      sharesCents: { 2: 1000 },
      shoppingItemIds: [],
    })
  })

  it('in modifica un eliminato con quota preesistente resta selezionato ed editabile', () => {
    // Spesa da 10€ pagata da mario: 4€ a carico dell'eliminato, 6€ di luigi.
    const bill: BillDTO = {
      billId: 2,
      description: 'Cena',
      amount: 10,
      notes: '',
      buyer: { userId: 1, username: 'mario' },
      transactions: [
        { userId: 4, amount: -4 },
        { userId: 2, amount: -6 },
        { userId: 1, amount: 10 },
      ],
    }
    renderForm({ bill, members: membersWithDeleted })

    const checkbox = screen.getByLabelText('Partecipa UtenteEliminato')
    expect(checkbox).toHaveProperty('checked', true)
    expect(checkbox).toHaveProperty('disabled', false)
    expect(screen.getByLabelText('Quota UtenteEliminato')).toHaveProperty(
      'value',
      '4,00',
    )
  })
})

// Sezione "Articoli acquistati": visibile solo in creazione con groupId.
describe('BillForm — articoli della lista spesa', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  function mockItems(content: object[]) {
    mockedGet.mockResolvedValue({ data: { content, totalPages: 1, number: 0 } })
  }

  it('senza groupId la sezione non compare e non parte nessuna query', () => {
    renderForm()

    expect(screen.queryByText('Articoli acquistati')).toBeNull()
    expect(mockedGet).not.toHaveBeenCalled()
  })

  it('con groupId elenca gli articoli attivi e li passa in shoppingItemIds', async () => {
    mockItems([
      { itemId: 10, groupId: 5, name: 'Latte', note: 'x6', toBuy: true },
      { itemId: 11, groupId: 5, name: 'Uova', note: '', toBuy: true },
    ])
    const onSubmit = renderForm({ groupId: 5 })

    expect(await screen.findByText('Articoli acquistati')).toBeTruthy()
    expect(mockedGet).toHaveBeenCalledWith('/shopping-items/group/5', {
      params: { page: 0, size: 100, toBuy: true },
    })

    fireEvent.click(screen.getByLabelText('Acquistato Latte'))
    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Spesa' },
    })
    fireEvent.change(screen.getByLabelText('Importo (€)'), {
      target: { value: '10' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Dividi equamente' }))
    submit()

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ shoppingItemIds: [10] }),
    )
  })

  it('lista vuota: la sezione non si mostra', async () => {
    mockItems([])
    renderForm({ groupId: 5 })

    // Attende che la query risponda (lo spinner sparisce) prima dell'assert.
    await screen.findByLabelText('Partecipa mario')
    await vi.waitFor(() => expect(mockedGet).toHaveBeenCalled())
    expect(screen.queryByText('Articoli acquistati')).toBeNull()
  })

  it('in modifica la sezione non compare nemmeno con groupId', async () => {
    mockItems([{ itemId: 10, groupId: 5, name: 'Latte', toBuy: true }])
    const bill: BillDTO = {
      billId: 1,
      description: 'Cinema',
      amount: 10,
      notes: '',
      buyer: { userId: 1, username: 'mario' },
      transactions: [{ userId: 1, amount: 0 }],
    }
    renderForm({ bill, groupId: 5 })

    expect(screen.getByLabelText('Descrizione')).toHaveProperty(
      'value',
      'Cinema',
    )
    expect(screen.queryByText('Articoli acquistati')).toBeNull()
  })
})
