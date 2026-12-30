import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import GroupDetailPage from './GroupDetailPage'
import { AuthContext, type AuthContextValue } from '@/auth/auth-context'
import { api } from '@/api/client'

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
const mockedPost = vi.mocked(api.post)
const mockedPut = vi.mocked(api.put)
const mockedDelete = vi.mocked(api.delete)

const group = {
  groupId: 5,
  name: 'Vacanze',
  description: 'Viaggio estivo',
  creationDate: '2026-08-01',
}

const members = [
  {
    userId: 1,
    username: 'mario',
    email: 'mario@example.com',
    role: 'ADMIN',
    dataIngresso: '2026-08-01',
  },
  {
    userId: 2,
    username: 'luigi',
    email: 'luigi@example.com',
    role: 'MEMBER',
    dataIngresso: '2026-08-02',
  },
]

const balance = {
  userId: 1,
  username: 'mario',
  totalPaid: 0,
  totalOwed: 0,
  netBalance: 0,
}

function mockApi({
  membersData = members,
  friends = { content: [], totalPages: 0, number: 0 },
  settlements = [],
  bills = { content: [], totalPages: 0, number: 0 },
  balanceData = balance,
  groupSettlements = [],
  shoppingItems = { content: [], totalElements: 0, totalPages: 0, number: 0 },
  payments = { content: [], totalPages: 0, number: 0 },
}: {
  membersData?: object[]
  friends?: object
  settlements?: object[]
  bills?: object
  balanceData?: object
  groupSettlements?: object[]
  shoppingItems?: object
  payments?: object
} = {}) {
  mockedGet.mockImplementation((url: string) => {
    if (url === '/groups/5') return Promise.resolve({ data: group })
    if (url === '/groups/5/members')
      return Promise.resolve({ data: membersData })
    if (url === '/groups/5/settlement-status')
      return Promise.resolve({ data: settlements })
    if (url === '/groups/5/balance')
      return Promise.resolve({ data: balanceData })
    if (url === '/groups/5/simplified-settlements')
      return Promise.resolve({ data: groupSettlements })
    if (url === '/user/getFriends') return Promise.resolve({ data: friends })
    if (url === '/bills/group/5') return Promise.resolve({ data: bills })
    if (url === '/shopping-items/group/5')
      return Promise.resolve({ data: shoppingItems })
    if (url === '/payments') return Promise.resolve({ data: payments })
    return Promise.reject(new Error(`GET non mockata: ${url}`))
  })
}

function renderDetail(currentUserId = 1) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const authValue = {
    user: {
      userId: currentUserId,
      username: 'mario',
      email: 'mario@example.com',
    },
    token: 'token',
    isLoading: false,
    isError: false,
    retryFetchUser: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
  } satisfies AuthContextValue
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue}>
        <MemoryRouter initialEntries={['/groups/5']}>
          <Routes>
            <Route path="/groups/:groupId" element={<GroupDetailPage />} />
            <Route path="/groups" element={<p>Lista gruppi</p>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockApi()
})

describe('GroupDetailPage', () => {
  it('mostra info gruppo e, nel modale, i membri con ruolo', async () => {
    renderDetail()

    await screen.findByRole('heading', { name: 'Vacanze' })
    expect(screen.getByText('Viaggio estivo')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Visualizza membri/ }))
    expect(await screen.findByText('luigi')).toBeTruthy()
    expect(screen.getByText('Admin')).toBeTruthy()
    expect(screen.getByText('Membro')).toBeTruthy()
  })

  it('nasconde le azioni admin a un semplice membro', async () => {
    renderDetail(2)

    await screen.findByRole('heading', { name: 'Vacanze' })
    expect(screen.queryByRole('button', { name: 'Elimina gruppo' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Modifica gruppo' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Esci dal gruppo' })).toBeTruthy()
    // La lista della spesa è visibile a tutti i membri.
    expect(
      screen.getByRole('button', { name: /Lista della spesa/ }),
    ).toBeTruthy()
  })

  it('apre la lista della spesa del gruppo', async () => {
    mockApi({
      shoppingItems: {
        content: [{ itemId: 1, groupId: 5, name: 'Latte', toBuy: true }],
        totalElements: 1,
        totalPages: 1,
        number: 0,
      },
    })
    renderDetail()

    await screen.findByRole('heading', { name: 'Vacanze' })
    // Il pulsante sotto "Visualizza membri" mostra il numero di elementi in lista.
    fireEvent.click(
      await screen.findByRole('button', { name: 'Lista della spesa (1)' }),
    )

    expect(await screen.findByText('Latte')).toBeTruthy()
  })

  it('modifica nome e descrizione come query params', async () => {
    mockedPut.mockResolvedValue({ data: group })
    renderDetail()

    fireEvent.click(
      await screen.findByRole('button', { name: 'Modifica gruppo' }),
    )
    fireEvent.change(screen.getByLabelText('Nome'), {
      target: { value: 'Vacanze 2026' },
    })
    fireEvent.submit(document.querySelector('form')!)

    await waitFor(() =>
      expect(mockedPut).toHaveBeenCalledWith('/groups/5', null, {
        params: { name: 'Vacanze 2026', description: 'Viaggio estivo' },
      }),
    )
  })

  it('aggiunge membri con gli userId nel body', async () => {
    mockApi({
      friends: {
        content: [{ userId: 9, username: 'anna', email: 'anna@example.com' }],
        totalPages: 1,
        number: 0,
      },
    })
    mockedPost.mockResolvedValue({ data: group })
    renderDetail()

    fireEvent.click(
      await screen.findByRole('button', { name: /Visualizza membri/ }),
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Aggiungi amici' }),
    )
    fireEvent.click(await screen.findByRole('checkbox'))
    fireEvent.submit(document.querySelector('form')!)

    await waitFor(() =>
      expect(mockedPost).toHaveBeenCalledWith('/groups/addUsers/5', [9]),
    )
  })

  it('aggiunge un ospite senza richiedere email o account', async () => {
    mockedPost.mockResolvedValue({
      data: { userId: 3, username: 'anna', guest: true },
    })
    renderDetail()

    fireEvent.click(
      await screen.findByRole('button', { name: /Visualizza membri/ }),
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Aggiungi ospite' }),
    )
    fireEvent.change(await screen.findByLabelText('Nome'), {
      target: { value: 'anna' },
    })
    fireEvent.submit(document.querySelector('#addGuestForm')!)

    await waitFor(() =>
      expect(mockedPost).toHaveBeenCalledWith('/groups/5/guests', null, {
        params: { name: 'anna' },
      }),
    )
  })

  it('trasferisce un ospite a un membro registrato', async () => {
    mockApi({
      membersData: [
        ...members,
        {
          userId: 3,
          username: 'anna',
          email: null,
          role: 'MEMBER',
          guest: true,
        },
      ],
    })
    mockedPost.mockResolvedValue({ data: group })
    renderDetail()

    fireEvent.click(
      await screen.findByRole('button', { name: /Visualizza membri/ }),
    )
    expect(await screen.findByText('Ospite')).toBeTruthy()
    expect(
      screen.queryByRole('button', {
        name: 'Invia richiesta di amicizia a anna',
      }),
    ).toBeNull()
    fireEvent.click(
      screen.getByRole('button', { name: 'Trasferisci ospite anna' }),
    )
    fireEvent.click(await screen.findByLabelText('Trasferisci a'))
    const option = await screen.findByRole('option', { name: 'luigi' })
    fireEvent.pointerDown(option)
    fireEvent.click(option)
    fireEvent.submit(document.querySelector('#transferGuestForm')!)

    await waitFor(() =>
      expect(mockedPost).toHaveBeenCalledWith(
        '/groups/5/guests/3/transfer',
        null,
        {
          params: { targetUserId: 2 },
        },
      ),
    )
  })

  it('al 409 mostra i debiti pendenti e riprova con force=true', async () => {
    mockApi({
      settlements: [
        {
          debtor: { userId: 2, username: 'luigi' },
          creditor: { userId: 1, username: 'mario' },
          amount: 42.5,
        },
      ],
    })
    mockedDelete
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 409, data: {} },
      })
      .mockResolvedValueOnce({ data: {} })
    renderDetail()

    fireEvent.click(
      await screen.findByRole('button', { name: 'Elimina gruppo' }),
    )
    expect(
      screen.getByText(/rimuoverà spese, rimborsi e saldi del gruppo/),
    ).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Elimina' }))

    // Dopo il 409 vengono caricati e mostrati i debiti pendenti.
    await screen.findByText('Elimina comunque')
    expect(screen.getByText(/42,50/)).toBeTruthy()
    expect(mockedGet).toHaveBeenCalledWith('/groups/5/settlement-status')
    expect(mockedDelete).toHaveBeenCalledWith('/groups/5', {
      params: { force: false },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Elimina comunque' }))
    await waitFor(() =>
      expect(mockedDelete).toHaveBeenCalledWith('/groups/5', {
        params: { force: true },
      }),
    )
    await screen.findByText('Lista gruppi')
  })

  it('esce dal gruppo e torna alla lista', async () => {
    mockedDelete.mockResolvedValue({ data: {} })
    renderDetail()

    fireEvent.click(
      await screen.findByRole('button', { name: 'Esci dal gruppo' }),
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Esci' }))

    await waitFor(() =>
      expect(mockedDelete).toHaveBeenCalledWith('/groups/leave/5'),
    )
    await screen.findByText('Lista gruppi')
  })

  const bill = {
    billId: 9,
    description: 'Cena',
    amount: 50,
    notes: 'Pizzeria',
    creationDate: '2026-08-10',
    groupId: 5,
    buyer: { userId: 1, username: 'mario' },
    // Transazioni con segno, come dal backend: debitore -50, credito del buyer +50.
    transactions: [
      { transactionId: 1, userId: 2, amount: -50 },
      { transactionId: 2, userId: 1, amount: 50 },
    ],
  }

  it('mostra le spese del gruppo con buyer e importo', async () => {
    mockApi({ bills: { content: [bill], totalPages: 1, number: 0 } })
    renderDetail()

    await screen.findByText('Cena')
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === 'P' && /Pagata da mario/.test(el.textContent ?? ''),
      ),
    ).toBeTruthy()
    expect(screen.getByText(/50,00/)).toBeTruthy()
    expect(mockedGet).toHaveBeenCalledWith('/bills/group/5', {
      params: { page: 0, size: 20 },
    })
  })

  it('mostra modifica/eliminazione a qualsiasi membro del gruppo', async () => {
    mockApi({ bills: { content: [bill], totalPages: 1, number: 0 } })
    renderDetail(2) // luigi: semplice membro, non buyer — può comunque gestire la spesa

    await screen.findByText('Cena')
    expect(screen.getByRole('button', { name: 'Modifica Cena' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Elimina Cena' })).toBeTruthy()
  })

  it('cliccando una spesa si apre il dettaglio in sola lettura', async () => {
    mockApi({ bills: { content: [bill], totalPages: 1, number: 0 } })
    renderDetail()

    fireEvent.click(await screen.findByText('Cena'))

    // Modale read-only: contesto, buyer, quote con nomi risolti, nessun campo del form.
    expect(await screen.findByText(/10 ago 2026 · Gruppo/)).toBeTruthy()
    expect(screen.getByText('Pagato da')).toBeTruthy()
    expect(screen.getByText('Quote')).toBeTruthy()
    expect(screen.getByText('luigi')).toBeTruthy()
    expect(screen.queryByLabelText('Descrizione')).toBeNull()
  })

  it('elimina una spesa dopo conferma', async () => {
    mockApi({ bills: { content: [bill], totalPages: 1, number: 0 } })
    mockedDelete.mockResolvedValue({ data: {} })
    renderDetail()

    fireEvent.click(await screen.findByRole('button', { name: 'Elimina Cena' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Elimina' }))

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith('/bills/9'))
  })

  it('crea una spesa dal modale con tutti i membri selezionati di default', async () => {
    mockApi()
    mockedPost.mockResolvedValue({ data: { billId: 42 } })
    renderDetail()

    fireEvent.click(await screen.findByRole('button', { name: 'Nuova spesa' }))

    expect(await screen.findByLabelText('Partecipa mario')).toHaveProperty(
      'checked',
      true,
    )
    expect(screen.getByLabelText('Partecipa luigi')).toHaveProperty(
      'checked',
      true,
    )
    expect(screen.getByLabelText('Pagato da').textContent).toContain(
      'mario (Tu)',
    )

    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Cena' },
    })
    fireEvent.change(screen.getByLabelText('Importo (€)'), {
      target: { value: '100' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Dividi equamente' }))
    fireEvent.submit(
      document.querySelector('[data-slot="dialog-content"] form')!,
    )

    await waitFor(() =>
      expect(mockedPost).toHaveBeenCalledWith(
        '/bills/new',
        { 1: 50, 2: 50 },
        {
          params: {
            description: 'Cena',
            amount: 100,
            notes: '',
            groupId: 5,
            buyerId: 1,
          },
        },
      ),
    )
  })

  it('esclude i partecipanti deselezionati dalla nuova spesa', async () => {
    mockApi()
    mockedPost.mockResolvedValue({ data: { billId: 43 } })
    renderDetail()

    fireEvent.click(await screen.findByRole('button', { name: 'Nuova spesa' }))
    await screen.findByLabelText('Partecipa luigi')
    fireEvent.click(screen.getByLabelText('Partecipa luigi'))

    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Cena' },
    })
    fireEvent.change(screen.getByLabelText('Importo (€)'), {
      target: { value: '100' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Dividi equamente' }))
    fireEvent.submit(
      document.querySelector('[data-slot="dialog-content"] form')!,
    )

    await waitFor(() =>
      expect(mockedPost).toHaveBeenCalledWith(
        '/bills/new',
        { 1: 100 },
        {
          params: {
            description: 'Cena',
            amount: 100,
            notes: '',
            groupId: 5,
            buyerId: 1,
          },
        },
      ),
    )
  })

  it('modifica una spesa: dati in query params e ripartizione nel body', async () => {
    mockApi({ bills: { content: [bill], totalPages: 1, number: 0 } })
    mockedPut.mockResolvedValue({ data: bill })
    renderDetail()

    fireEvent.click(
      await screen.findByRole('button', { name: 'Modifica Cena' }),
    )

    // Il form è precompilato dalla spesa: cambio solo la descrizione.
    const dialog = document.querySelector('[data-slot="dialog-content"]')!
    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Cena sushi' },
    })
    fireEvent.submit(dialog.querySelector('form')!)

    await waitFor(() =>
      expect(mockedPut).toHaveBeenCalledWith(
        '/bills/9',
        { 2: 50 },
        {
          params: {
            description: 'Cena sushi',
            amount: 50,
            notes: 'Pizzeria',
            buyerId: 1,
          },
        },
      ),
    )
  })

  it('modifica solo i metadati di una spesa con un ex membro', async () => {
    const billWithFormer = {
      ...bill,
      formerParticipants: [{ userId: 3, username: 'anna' }],
      transactions: [
        { transactionId: 1, userId: 3, amount: -50 },
        { transactionId: 2, userId: 1, amount: 50 },
      ],
    }
    mockApi({ bills: { content: [billWithFormer], totalPages: 1, number: 0 } })
    mockedPut.mockResolvedValue({ data: billWithFormer })
    renderDetail()

    fireEvent.click(
      await screen.findByRole('button', { name: 'Modifica Cena' }),
    )

    expect(await screen.findByLabelText('Partecipa anna')).toHaveProperty(
      'disabled',
      true,
    )
    expect(screen.getByLabelText('Quota anna')).toHaveProperty('value', '50,00')
    expect(screen.getByLabelText('Quota anna')).toHaveProperty('disabled', true)
    expect(screen.getByLabelText('Importo (€)')).toHaveProperty(
      'disabled',
      true,
    )
    fireEvent.change(screen.getByLabelText('Descrizione'), {
      target: { value: 'Cena corretta' },
    })
    fireEvent.submit(
      document.querySelector('[data-slot="dialog-content"] form')!,
    )

    await waitFor(() =>
      expect(mockedPut).toHaveBeenCalledWith(
        '/bills/9',
        { 3: 50 },
        {
          params: {
            description: 'Cena corretta',
            amount: 50,
            notes: 'Pizzeria',
            buyerId: 1,
          },
        },
      ),
    )
  })

  it('non consente eliminazione di una spesa con un ex membro', async () => {
    const billWithFormer = {
      ...bill,
      formerParticipants: [{ userId: 2, username: 'luigi' }],
    }
    mockApi({ bills: { content: [billWithFormer], totalPages: 1, number: 0 } })
    renderDetail()

    fireEvent.click(await screen.findByRole('button', { name: 'Elimina Cena' }))

    expect(
      await screen.findByText(/saldi già trasferiti degli ex membri/),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Elimina' })).toHaveProperty(
      'disabled',
      true,
    )
    expect(mockedDelete).not.toHaveBeenCalledWith('/bills/9')
  })

  it('blocca la modifica se la somma delle quote non pareggia l’importo', async () => {
    mockApi({ bills: { content: [bill], totalPages: 1, number: 0 } })
    renderDetail()

    fireEvent.click(
      await screen.findByRole('button', { name: 'Modifica Cena' }),
    )
    fireEvent.change(screen.getByLabelText('Quota luigi'), {
      target: { value: '40' },
    })
    fireEvent.submit(
      document.querySelector('[data-slot="dialog-content"] form')!,
    )

    await screen.findByText(/non pareggia l'importo/)
    expect(mockedPut).not.toHaveBeenCalled()
  })

  it('mostra saldo e settlement semplificati del gruppo e rimborsa passando il groupId', async () => {
    mockApi({
      balanceData: {
        userId: 1,
        username: 'mario',
        totalPaid: 10,
        totalOwed: 30,
        netBalance: -20,
      },
      groupSettlements: [
        {
          debtor: { userId: 1, username: 'mario' },
          creditor: { userId: 2, username: 'luigi' },
          amount: 20,
        },
      ],
    })
    mockedPost.mockResolvedValue({ data: { paymentId: 7 } })
    renderDetail()

    // Saldo nel gruppo nella card; i settlement sono nel modale "Dettagli".
    await screen.findByText('Il tuo saldo nel gruppo')
    expect(screen.getByText('-20,00 €')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dettagli (1)' }))
    expect(
      await screen.findByText(
        (_, element) =>
          element?.tagName === 'P' &&
          element?.textContent?.replace(/\s+/g, ' ') === 'Devi 20,00 € a luigi',
      ),
    ).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Rimborsa' }))

    // Importo pre-compilato al massimo del debito; groupId passato al backend.
    expect(await screen.findByLabelText('Importo (€)')).toHaveProperty(
      'value',
      '20,00',
    )
    fireEvent.submit(
      document.querySelector('[data-slot="dialog-content"] form')!,
    )

    await waitFor(() =>
      expect(mockedPost).toHaveBeenCalledWith('/payments', null, {
        params: { payeeId: 2, amount: 20, groupId: 5 },
      }),
    )
    expect(mockedGet).toHaveBeenCalledWith('/groups/5/simplified-settlements')
  })

  it('mostra quote bilanciate quando non ci sono trasferimenti semplificati', async () => {
    renderDetail()

    fireEvent.click(await screen.findByRole('button', { name: 'Dettagli (0)' }))
    expect(await screen.findByText('Quote bilanciate.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Rimborsa' })).toBeNull()
  })

  it('mostra i settlement tra altri membri senza azione di rimborso', async () => {
    mockApi({
      groupSettlements: [
        {
          debtor: { userId: 2, username: 'luigi' },
          creditor: { userId: 3, username: 'anna' },
          amount: 12.5,
        },
      ],
    })
    renderDetail()

    fireEvent.click(await screen.findByRole('button', { name: 'Dettagli (1)' }))
    expect(await screen.findByText('luigi')).toBeTruthy()
    expect(screen.getByText('anna')).toBeTruthy()
    expect(screen.getByText('12,50 €')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Rimborsa' })).toBeNull()
  })

  it('consente al creditore di registrare un rimborso ricevuto nel gruppo', async () => {
    mockApi({
      groupSettlements: [
        {
          debtor: { userId: 2, username: 'luigi' },
          creditor: { userId: 1, username: 'mario' },
          amount: 14.26,
        },
      ],
    })
    mockedPost.mockResolvedValue({ data: { paymentId: 9 } })
    renderDetail()

    fireEvent.click(await screen.findByRole('button', { name: 'Dettagli (1)' }))
    expect(
      await screen.findByText(
        (_, element) =>
          element?.tagName === 'P' &&
          element?.textContent?.replace(/\s+/g, ' ') ===
            'luigi ti deve 14,26 €',
      ),
    ).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Rimborsa' }))

    expect(
      await screen.findByText('Registra rimborso da luigi'),
    ).toBeTruthy()
    expect(screen.getByLabelText('Importo (€)')).toHaveProperty(
      'value',
      '14,26',
    )
    fireEvent.submit(document.querySelector('#paySettlementForm')!)

    await waitFor(() =>
      expect(mockedPost).toHaveBeenCalledWith('/payments/received', null, {
        params: { payerId: 2, amount: 14.26, groupId: 5 },
      }),
    )
  })

  it('consente al creditore di dimenticare il debito semplificato di un utente eliminato', async () => {
    mockApi({
      groupSettlements: [
        {
          debtor: { userId: 2, username: 'UtenteEliminato', deleted: true },
          creditor: { userId: 1, username: 'mario' },
          amount: 12,
        },
      ],
    })
    mockedPost.mockResolvedValue({ data: { paymentId: 8 } })
    renderDetail()

    fireEvent.click(await screen.findByRole('button', { name: 'Dettagli (1)' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Utente eliminato' }),
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Dimentica il debito' }),
    )

    await waitFor(() =>
      expect(mockedPost).toHaveBeenCalledWith('/payments/forgive', null, {
        params: { payerId: 2, groupId: 5 },
      }),
    )
  })

  it('gestisce errore e retry dei settlement semplificati', async () => {
    let fail = true
    const defaultGet = mockedGet.getMockImplementation()!
    mockedGet.mockImplementation((url: string) => {
      if (url === '/groups/5/simplified-settlements' && fail) {
        return Promise.reject(new Error('offline'))
      }
      return defaultGet(url)
    })
    renderDetail()

    await screen.findByRole('button', { name: 'Riprova' })
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Riprova' }))
    expect(
      await screen.findByRole('button', { name: 'Dettagli (0)' }),
    ).toBeTruthy()
  })

  it('nel tab Rimborsi mostra tutti i rimborsi del gruppo, anche tra altri membri', async () => {
    mockApi({
      payments: {
        content: [
          // Rimborso dell'utente autenticato.
          {
            paymentId: 1,
            payer: { userId: 1, username: 'mario' },
            payee: { userId: 2, username: 'luigi' },
            groupId: 5,
            amount: 10,
            date: '2026-08-15',
            notes: '',
          },
          // Rimborso tra altri membri: copy e importo neutri, senza "ti".
          {
            paymentId: 2,
            payer: { userId: 2, username: 'luigi' },
            payee: { userId: 3, username: 'anna' },
            groupId: 5,
            amount: 8,
            date: '2026-08-16',
            notes: '',
          },
        ],
        totalPages: 1,
        number: 0,
      },
    })
    renderDetail()

    await screen.findByRole('heading', { name: 'Vacanze' })
    // Il pannello Rimborsi è smontato finché non si apre il tab: nessuna chiamata.
    expect(mockedGet).not.toHaveBeenCalledWith('/payments', expect.anything())

    fireEvent.click(screen.getByRole('tab', { name: 'Rimborsi' }))

    const textIs = (text: string) => (_: string, el: Element | null) =>
      el?.tagName === 'P' &&
      el.textContent?.replace(/\s+/g, ' ').trim() === text
    expect(
      await screen.findByText(textIs('Hai rimborsato 10,00 € a luigi')),
    ).toBeTruthy()
    expect(
      screen.getByText(textIs('luigi ha rimborsato 8,00 € a anna')),
    ).toBeTruthy()
    expect(mockedGet).toHaveBeenCalledWith('/payments', {
      params: { page: 0, size: 20, groupId: 5 },
    })
  })

  it('mostra lo stato vuoto contestuale nel tab Rimborsi', async () => {
    renderDetail()

    fireEvent.click(await screen.findByRole('tab', { name: 'Rimborsi' }))

    await screen.findByText('Nessun rimborso nel gruppo ancora.')
  })
})
