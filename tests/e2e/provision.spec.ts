import type { Page } from '@playwright/test'
import { test, expect, collectReports, mockApplication, mockSite } from './fixtures'

const created = { id: 'ged-auto', href: '/data-fair/api/v1/datasets/ged-auto', title: 'GED test - GED' }

async function mockDatasets (page: Page, options: { existing?: { id: string, href: string, title: string }, postStatus?: number, patchStatus?: number } = {}) {
  const calls = { post: null as any, patch: null as any }
  await page.route('**/data-fair/api/v1/datasets?**', route => route.fulfill({ json: { results: options.existing ? [options.existing] : [] } }))
  await page.route('**/data-fair/api/v1/datasets', (route) => {
    calls.post = route.request().postDataJSON()
    if (options.postStatus) return route.fulfill({ status: options.postStatus, body: 'Permission refusée' })
    return route.fulfill({ status: 201, json: created })
  })
  await page.route('**/data-fair/api/v1/datasets/*', (route) => {
    if (route.request().method() === 'PATCH') {
      calls.patch = route.request().postDataJSON()
      if (options.patchStatus) return route.fulfill({ status: options.patchStatus, body: 'Permission refusée' })
      return route.fulfill({ json: {} })
    }
    return route.fulfill({ json: { schema: [{ key: 'path' }, { key: 'nom' }], rest: { history: true } } })
  })
  await page.route('**/data-fair/api/v1/datasets/*/{lines,values}**', route => route.fulfill({ json: route.request().url().includes('/values/') ? [] : { total: 0, results: [] } }))
  return calls
}

test('creates the application fragment dataset and completes its schema', async ({ page }) => {
  await mockSite(page)
  const calls = await mockDatasets(page)
  await mockApplication(page, { metadata: [{ key: 'auteur', title: 'Auteur', type: 'string' }] })
  await page.goto('/')
  await expect(page.getByText('Ce dossier est vide.')).toBeVisible()

  expect(calls.post).toMatchObject({ isRest: true, rest: { history: true }, partOf: { type: 'application', id: 'app0' }, owner: { type: 'user', id: 'test-user', name: 'Test User' } })
  const keys = calls.post.schema.map((f: any) => f.key)
  expect(keys).toEqual(expect.arrayContaining(['path', 'nom', 'attachmentPath', 'auteur']))
  expect(calls.post.schema.find((f: any) => f.key === 'attachmentPath')['x-refersTo']).toBe('http://schema.org/DigitalDocument')
  // the metadata column missing from the stored schema is added, none is removed
  expect(calls.patch.schema.map((f: any) => f.key)).toEqual(expect.arrayContaining(['path', 'nom', 'auteur']))
})

test('reuses the existing application fragment', async ({ page }) => {
  await mockSite(page)
  const calls = await mockDatasets(page, { existing: { id: 'ged-existing', href: '/data-fair/api/v1/datasets/ged-existing', title: 'GED existante' } })
  await mockApplication(page, {})
  await page.goto('/')
  await expect(page.getByText('Ce dossier est vide.')).toBeVisible()
  expect(calls.post).toBeNull()
})

test.describe('provisioning failure', () => {
  test.use({ expectedConsole: ['status of 403'] })
  test('displays the error and offers to retry, without a report', async ({ page }) => {
    const reports = collectReports(page)
    await mockSite(page)
    await mockDatasets(page, { postStatus: 403 })
    await mockApplication(page, {})
    await page.goto('/')
    await expect(page.getByText('Impossible d\'ouvrir la GED')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible()
    expect(reports).toEqual([])
  })
})

test.describe('schema sync refused', () => {
  test.use({ expectedConsole: ['status of 403'] })
  test('a reader browses the documents anyway', async ({ page }) => {
    await mockSite(page)
    const calls = await mockDatasets(page, { existing: created, patchStatus: 403 })
    await mockApplication(page, { metadata: [{ key: 'auteur', title: 'Auteur', type: 'string' }] })
    await page.goto('/')
    await expect(page.getByText('Ce dossier est vide.')).toBeVisible()
    expect(calls.patch).not.toBeNull()
  })
})

test('reports a chosen dataset that lacks the GED columns', async ({ page }) => {
  const reports = collectReports(page)
  await mockSite(page)
  await page.route('**/data-fair/api/v1/datasets/autre**', route => route.fulfill({ json: { schema: [{ key: 'titre' }], rest: {} } }))
  await mockApplication(page, { datasets: [{ id: 'autre', href: '/data-fair/api/v1/datasets/autre' }] })
  await page.goto('/')
  await expect(page.locator('.v-empty-state__text')).toContainText('n\'a pas les colonnes de la GED')
  await expect.poll(() => reports.length).toBe(1)
  expect(reports[0]).toMatch(/^Configuration incomplète\. Le jeu de données choisi n'a pas les colonnes de la GED/)
})

test('reports a metadata key the application keeps for itself', async ({ page }) => {
  const reports = collectReports(page)
  await mockSite(page)
  await mockApplication(page, { metadata: [{ key: 'path', title: 'Chemin', type: 'string' }] })
  await page.goto('/')
  await expect.poll(() => reports).toEqual(['Configuration incomplète. La clé de métadonnée « path » est réservée par la GED. Choisissez-en une autre.'])
  await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible()
})

test.describe('a chosen dataset that fails', () => {
  test.use({ expectedConsole: ['status of 404', 'status of 403'] })

  test('reports a deleted dataset', async ({ page }) => {
    const reports = collectReports(page)
    await mockSite(page)
    await page.route('**/data-fair/api/v1/datasets/autre**', route => route.fulfill({ status: 404, body: 'Dataset not found' }))
    await mockApplication(page, { datasets: [{ id: 'autre', href: '/data-fair/api/v1/datasets/autre' }] })
    await page.goto('/')
    await expect(page.locator('.v-empty-state__text')).toHaveText('Le jeu de données de cette visualisation est introuvable.')
    await expect.poll(() => reports).toEqual(["Cette visualisation ne peut pas s'afficher. Le jeu de données de cette visualisation est introuvable."])
  })

  test('never reports a dataset the visitor may not read', async ({ page }) => {
    const reports = collectReports(page)
    await mockSite(page)
    await page.route('**/data-fair/api/v1/datasets/autre**', route => route.fulfill({ status: 403, body: 'Permission manquante' }))
    await mockApplication(page, { datasets: [{ id: 'autre', href: '/data-fair/api/v1/datasets/autre' }] })
    await page.goto('/')
    await expect(page.getByText("Le jeu de données de la GED n'est pas accessible.")).toBeVisible()
    expect(reports).toEqual([])
  })
})
