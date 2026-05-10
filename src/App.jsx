import { useEffect, useMemo, useRef, useState } from 'react'

const sheetSizes = [
  { id: 1, name: 'Estándar', width: 1830, height: 2440 },
  { id: 2, name: 'Grande', width: 1830, height: 2750 },
  { id: 3, name: 'XL', width: 2100, height: 2800 },
]

const defaultPieces = [
  {
    id: 1,
    name: 'Lateral Izquierdo',
    width: 600,
    height: 720,
    qty: 2,
    rotation: true,
    grain: 'Vertical',
  },
  {
    id: 2,
    name: 'Base',
    width: 560,
    height: 600,
    qty: 1,
    rotation: true,
    grain: 'Horizontal',
  },
  {
    id: 3,
    name: 'Entrepaño',
    width: 560,
    height: 580,
    qty: 3,
    rotation: true,
    grain: 'Horizontal',
  },
]

function sortPiecesForSeries(list) {
  return [...list].sort((a, b) => {
    const primaryA = Math.max(a.width, a.height)
    const primaryB = Math.max(b.width, b.height)
    if (primaryA !== primaryB) return primaryB - primaryA

    const secondaryA = Math.min(a.width, a.height)
    const secondaryB = Math.min(b.width, b.height)
    if (secondaryA !== secondaryB) return secondaryB - secondaryA

    return b.width * b.height - a.width * a.height
  })
}

function expandPieces(pieces) {
  const list = []

  pieces.forEach((piece) => {
    for (let i = 0; i < piece.qty; i++) {
      list.push({
        ...piece,
        uniqueId: `${piece.id}-${i}`,
      })
    }
  })

  return sortPiecesForSeries(list)
}

function getOrientations(piece, sawMargin) {
  const original = {
    width: piece.width + sawMargin,
    height: piece.height + sawMargin,
    rotated: false,
  }

  const canRotate = piece.rotation && piece.grain !== 'Vertical'
  if (!canRotate) return [original]

  return [
    original,
    {
      width: piece.height + sawMargin,
      height: piece.width + sawMargin,
      rotated: true,
    },
  ]
}

function createSheet(width, height) {
  return {
    id: 0,
    placements: [],
    shelves: [],
    usedArea: 0,
    usedHeight: 0,
    width,
    height,
  }
}

function createShelf(y, height) {
  return {
    y,
    height,
    cursorX: 0,
    remainingWidth: 0,
    placements: [],
  }
}

function findBestPlacementOnSheet(sheet, piece, sawMargin) {
  let best = null
  const orientations = getOrientations(piece, sawMargin)

  sheet.shelves.forEach((shelf, shelfIndex) => {
    orientations.forEach((orientation) => {
      if (
        orientation.width <= shelf.remainingWidth &&
        orientation.height <= shelf.height
      ) {
        const candidate = {
          kind: 'existing-shelf',
          shelfIndex,
          x: shelf.cursorX,
          y: shelf.y,
          width: orientation.width,
          height: orientation.height,
          rotated: orientation.rotated,
          score: {
            shelfSlack: shelf.height - orientation.height,
            widthSlack: shelf.remainingWidth - orientation.width,
            left: shelf.cursorX,
            top: shelf.y,
          },
        }

        if (!best) {
          best = candidate
          return
        }

        const a = candidate.score
        const b = best.score

        const isBetter =
          best.kind === 'new-shelf' ||
          a.shelfSlack < b.shelfSlack ||
          (a.shelfSlack === b.shelfSlack && a.widthSlack < b.widthSlack) ||
          (a.shelfSlack === b.shelfSlack &&
            a.widthSlack === b.widthSlack &&
            (a.top < b.top || (a.top === b.top && a.left < b.left)))

        if (isBetter) best = candidate
      }
    })
  })

  const remainingHeight = sheet.height - sheet.usedHeight

  orientations.forEach((orientation) => {
    if (
      orientation.width <= sheet.width &&
      orientation.height <= remainingHeight
    ) {
      const candidate = {
        kind: 'new-shelf',
        x: 0,
        y: sheet.usedHeight,
        width: orientation.width,
        height: orientation.height,
        rotated: orientation.rotated,
        score: {
          shelfHeight: orientation.height,
          widthSlack: sheet.width - orientation.width,
          top: sheet.usedHeight,
          left: 0,
        },
      }

      if (!best) {
        best = candidate
        return
      }

      if (best.kind === 'new-shelf') {
        const a = candidate.score
        const b = best.score

        const isBetter =
          a.shelfHeight < b.shelfHeight ||
          (a.shelfHeight === b.shelfHeight && a.widthSlack < b.widthSlack) ||
          (a.shelfHeight === b.shelfHeight &&
            a.widthSlack === b.widthSlack &&
            (a.top < b.top || (a.top === b.top && a.left < b.left)))

        if (isBetter) best = candidate
      }
    }
  })

  return best
}

function placePieceOnSheet(sheet, piece, sawMargin) {
  const best = findBestPlacementOnSheet(sheet, piece, sawMargin)
  if (!best) return false

  const placement = {
    ...piece,
    x: best.x,
    y: best.y,
    drawWidth: best.width,
    drawHeight: best.height,
    rotated: best.rotated,
  }

  if (best.kind === 'existing-shelf') {
    const shelf = sheet.shelves[best.shelfIndex]
    shelf.placements.push(placement)
    shelf.cursorX += best.width
    shelf.remainingWidth -= best.width
  } else {
    const shelf = createShelf(best.y, best.height)
    shelf.cursorX = best.width
    shelf.remainingWidth = sheet.width - best.width
    shelf.placements.push(placement)
    sheet.shelves.push(shelf)
    sheet.usedHeight += best.height
  }

  sheet.placements.push(placement)
  sheet.usedArea += best.width * best.height
  return true
}

function parseBool(value, fallback = true) {
  const normalized = String(value ?? '').trim().toLowerCase()
  if (!normalized) return fallback
  if (['1', 'true', 'si', 'sí', 'yes', 'y', 'permite', 'permitida'].includes(normalized)) return true
  if (['0', 'false', 'no', 'n', 'bloqueada'].includes(normalized)) return false
  return fallback
}

function parseDimension(value) {
  const raw = String(value ?? '').trim().toLowerCase().replace(',', '.')
  if (!raw) return NaN

  const number = Number.parseFloat(raw.replace(/[^0-9.\-]/g, ''))
  if (Number.isNaN(number)) return NaN

  if (raw.includes('cm')) return Math.round(number * 10)
  return Math.round(number)
}

function parseImportedPieces(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  if (!lines.length) return []

  const cleanLines = lines.filter((line, index) => {
    if (index > 0) return true
    const header = line.toLowerCase()
    return !(
      header.includes('cantidad') ||
      header.includes('pieza') ||
      header.includes('medidas') ||
      header.includes('ancho') ||
      header.includes('alto')
    )
  })

  const pieces = []
  cleanLines.forEach((line, index) => {
    const parts = line
      .split(/[\t,;|]+/)
      .map((part) => part.trim())
      .filter(Boolean)

    if (parts.length < 4) return

    let qty = 1
    let name = ''
    let width = NaN
    let height = NaN
    let rotation = true
    let grain = 'Horizontal'

    const firstIsNumber = !Number.isNaN(Number(parts[0]))
    const secondIsNumber = !Number.isNaN(Number(parts[1]))

    if (firstIsNumber && !secondIsNumber) {
      qty = Math.max(1, Number(parts[0]))
      name = parts[1]
      width = parseDimension(parts[2])
      height = parseDimension(parts[3])
      rotation = parseBool(parts[4], true)
      grain = parts[5] || 'Horizontal'
    } else {
      name = parts[0]
      width = parseDimension(parts[1])
      height = parseDimension(parts[2])
      qty = Math.max(1, Number(parts[3]) || 1)
      rotation = parseBool(parts[4], true)
      grain = parts[5] || 'Horizontal'
    }

    if (!name || Number.isNaN(width) || Number.isNaN(height)) return

    pieces.push({
      id: Date.now() + index,
      name,
      width,
      height,
      qty,
      rotation,
      grain,
    })
  })

  return pieces
}

function buildCsvFromPieces(pieces) {
  const rows = [
    ['qty', 'name', 'width_mm', 'height_mm', 'rotation', 'grain'],
    ...pieces.map((piece) => [
      piece.qty,
      piece.name,
      piece.width,
      piece.height,
      piece.rotation ? 'true' : 'false',
      piece.grain,
    ]),
  ]

  return rows
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
    .join('\n')
}

function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function MetricCard({ title, value, subtext }) {
  return (
    <div className="bg-white rounded-3xl shadow-sm p-4 sm:p-5 border border-slate-200">
      <p className="text-xs sm:text-sm text-slate-500 mb-1">{title}</p>
      <h3 className="text-2xl sm:text-3xl font-bold text-slate-800">{value}</h3>
      {subtext ? <p className="text-[11px] sm:text-xs text-slate-500 mt-2">{subtext}</p> : null}
    </div>
  )
}

function SummaryRow({ label, value }) {
  return (
    <tr className="border-b border-slate-100 last:border-b-0">
      <td className="py-3 pr-3 text-slate-600 align-top">{label}</td>
      <td className="py-3 font-medium text-slate-800 text-right sm:text-left">{value}</td>
    </tr>
  )
}

function SectionTitle({ title, subtitle, right }) {
  return (
    <div className="flex items-start justify-between gap-3 mb-4">
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-800">{title}</h2>
        {subtitle ? <p className="text-xs sm:text-sm text-slate-500 mt-1">{subtitle}</p> : null}
      </div>
      {right}
    </div>
  )
}

export default function MelamineCutOptimizer() {
  const [projectName, setProjectName] = useState('Proyecto Nuevo')
  const [selectedSheet, setSelectedSheet] = useState(sheetSizes[0])
  const [customSheetEnabled, setCustomSheetEnabled] = useState(false)
  const [customSheet, setCustomSheet] = useState({ width: 1830, height: 2440 })
  const [sawMargin, setSawMargin] = useState(3)
  const [pieces, setPieces] = useState(defaultPieces)
  const [importText, setImportText] = useState('')
  const [installPrompt, setInstallPrompt] = useState(null)
  const [savedProjects, setSavedProjects] = useState([])
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const fileInputRef = useRef(null)
  const projectImportRef = useRef(null)

  useEffect(() => {
    const localProjects = localStorage.getItem('melamine-projects')

    if (localProjects) {
      try {
        setSavedProjects(JSON.parse(localProjects))
      } catch {
        console.warn('No fue posible cargar proyectos guardados')
      }
    }

    const autoSave = setInterval(() => {
      const projectData = {
        id: Date.now(),
        projectName,
        pieces,
        sawMargin,
        activeSheet,
        updatedAt: new Date().toISOString(),
      }

      localStorage.setItem('melamine-autosave', JSON.stringify(projectData))
    }, 5000)

    const iconSvg = encodeURIComponent(`
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
        <rect width="512" height="512" rx="96" fill="#0f172a" />
        <rect x="96" y="96" width="320" height="320" rx="32" fill="#1e293b" />
        <path d="M140 190h232" stroke="#38bdf8" stroke-width="28" stroke-linecap="round" />
        <path d="M140 256h180" stroke="#ffffff" stroke-width="28" stroke-linecap="round" />
        <path d="M140 322h120" stroke="#38bdf8" stroke-width="28" stroke-linecap="round" />
      </svg>
    `)

    const manifest = {
      id: '/',
      name: 'Optimizador de Corte Melamina',
      short_name: 'Corte Melamina',
      description: 'Sistema profesional de optimización de corte para fabricación de muebles.',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'portrait-primary',
      background_color: '#f8fafc',
      theme_color: '#0f172a',
      categories: ['business', 'productivity', 'utilities'],
      icons: [
        {
          src: `data:image/svg+xml,${iconSvg}`,
          sizes: '512x512',
          type: 'image/svg+xml',
          purpose: 'any maskable',
        },
      ],
    }

    const manifestBlob = new Blob([JSON.stringify(manifest)], {
      type: 'application/manifest+json',
    })

    const manifestUrl = URL.createObjectURL(manifestBlob)

    const manifestLink = document.createElement('link')
    manifestLink.rel = 'manifest'
    manifestLink.href = manifestUrl
    document.head.appendChild(manifestLink)

    const appleMeta = document.createElement('meta')
    appleMeta.name = 'apple-mobile-web-app-capable'
    appleMeta.content = 'yes'
    document.head.appendChild(appleMeta)

    const appleStatus = document.createElement('meta')
    appleStatus.name = 'apple-mobile-web-app-status-bar-style'
    appleStatus.content = 'black-translucent'
    document.head.appendChild(appleStatus)

    const mobileTitle = document.createElement('meta')
    mobileTitle.name = 'apple-mobile-web-app-title'
    mobileTitle.content = 'Corte Melamina'
    document.head.appendChild(mobileTitle)

    const themeMeta = document.createElement('meta')
    themeMeta.name = 'theme-color'
    themeMeta.content = '#0f172a'
    document.head.appendChild(themeMeta)

    const viewportMeta = document.createElement('meta')
    viewportMeta.name = 'viewport'
    viewportMeta.content = 'width=device-width, initial-scale=1, viewport-fit=cover'
    document.head.appendChild(viewportMeta)

    const beforeInstallPrompt = (event) => {
      event.preventDefault()
      setInstallPrompt(event)
    }

    window.addEventListener('beforeinstallprompt', beforeInstallPrompt)

    if ('serviceWorker' in navigator) {
      const swCode = `
        const CACHE_NAME = 'melamine-cut-v1';
        const STATIC_ASSETS = ['/'];

        self.addEventListener('install', (event) => {
          event.waitUntil(
            caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
          );
          self.skipWaiting();
        });

        self.addEventListener('activate', (event) => {
          event.waitUntil(
            caches.keys().then((keys) =>
              Promise.all(
                keys.map((key) => {
                  if (key !== CACHE_NAME) {
                    return caches.delete(key);
                  }
                })
              )
            )
          );
          self.clients.claim();
        });

        self.addEventListener('fetch', (event) => {
          if (event.request.method !== 'GET') return;

          event.respondWith(
            caches.match(event.request).then((cached) => {
              return (
                cached ||
                fetch(event.request)
                  .then((response) => {
                    const clone = response.clone();
                    caches.open(CACHE_NAME).then((cache) => {
                      cache.put(event.request, clone);
                    });
                    return response;
                  })
                  .catch(() => caches.match('/'))
              );
            })
          );
        });
      `

      const swBlob = new Blob([swCode], {
        type: 'application/javascript',
      })

      const swUrl = URL.createObjectURL(swBlob)

      navigator.serviceWorker
        .register(swUrl)
        .catch(() => {
          console.warn('No fue posible registrar el service worker')
        })
    }

    return () => {
      clearInterval(autoSave)
      window.removeEventListener('beforeinstallprompt', beforeInstallPrompt)
      document.head.removeChild(manifestLink)
      document.head.removeChild(themeMeta)
      document.head.removeChild(viewportMeta)
      document.head.removeChild(appleMeta)
      document.head.removeChild(appleStatus)
      document.head.removeChild(mobileTitle)
      URL.revokeObjectURL(manifestUrl)
    }
  }, [])

  const activeSheet = customSheetEnabled ? customSheet : selectedSheet
  const activeStrategy = {
    name: 'Balanceada 60/40',
    tag: 'RECOMENDADA',
    detail: '60% menor desperdicio • 40% menos cortes',
  }

  const expandedPieces = useMemo(() => expandPieces(pieces), [pieces])

  const invalidPieces = pieces.filter(
    (piece) => piece.width <= 0 || piece.height <= 0 || piece.qty <= 0
  )

  const optimization = useMemo(() => {
    const sheets = []
    const unplacedPieces = []

    const createNewSheet = () => {
      const sheet = createSheet(activeSheet.width, activeSheet.height)
      sheet.id = sheets.length + 1
      return sheet
    }

    const tryPlaceOnSheets = (piece) => {
      for (let i = 0; i < sheets.length; i++) {
        if (placePieceOnSheet(sheets[i], piece, sawMargin)) {
          return true
        }
      }

      const newSheet = createNewSheet()
      sheets.push(newSheet)
      return placePieceOnSheet(newSheet, piece, sawMargin)
    }

    expandedPieces.forEach((piece) => {
      const placed = tryPlaceOnSheets(piece)
      if (!placed) unplacedPieces.push(piece)
    })

    const totalArea = sheets.length * activeSheet.width * activeSheet.height
    const usedArea = sheets.reduce((acc, sheet) => acc + sheet.usedArea, 0)
    const usage = totalArea ? ((usedArea / totalArea) * 100).toFixed(1) : '0.0'

    const estimatedCuts = sheets.reduce((acc, sheet) => {
      const horizontalCuts = Math.max(0, sheet.shelves.length - 1)
      const verticalCuts = sheet.shelves.reduce(
        (sum, shelf) => sum + Math.max(0, shelf.placements.length - 1),
        0
      )
      return acc + horizontalCuts + verticalCuts
    }, 0)

    const totalLinearCut = sheets.reduce((acc, sheet) => {
      const horizontalCuts = Math.max(0, sheet.shelves.length - 1) * activeSheet.width
      const verticalCuts = sheet.shelves.reduce(
        (sum, shelf) => sum + Math.max(0, shelf.placements.length - 1) * shelf.height,
        0
      )
      return acc + horizontalCuts + verticalCuts
    }, 0)

    const productionSequence = sheets.flatMap((sheet) => {
      const steps = []

      sheet.shelves.forEach((shelf, shelfIndex) => {
        if (shelfIndex > 0) {
          steps.push({
            sheetId: sheet.id,
            type: 'horizontal',
            description: `Corte horizontal para separar banda ${shelfIndex + 1}`,
            length: activeSheet.width,
          })
        }

        const orderedPlacements = [...shelf.placements].sort((a, b) => a.x - b.x)

        orderedPlacements.forEach((piece, pieceIndex) => {
          if (pieceIndex > 0) {
            steps.push({
              sheetId: sheet.id,
              type: 'vertical',
              description: `Corte vertical para separar ${orderedPlacements[pieceIndex - 1].name} y ${piece.name}`,
              length: shelf.height,
            })
          }
        })
      })

      return steps.map((step, index) => ({ ...step, step: index + 1 }))
    })

    const productionPieces = sheets.flatMap((sheet) =>
      sheet.placements.map((piece, index) => ({
        sheetId: sheet.id,
        label: piece.name,
        code: `L${sheet.id}-${index + 1}`,
        width: piece.width,
        height: piece.height,
        rotated: piece.rotated,
      }))
    )

    return {
      sheets,
      usage,
      waste: (100 - Number(usage)).toFixed(1),
      totalPieces: expandedPieces.length,
      unplacedPieces,
      estimatedCuts,
      totalLinearCut,
      productionSequence,
      productionPieces,
    }
  }, [expandedPieces, sawMargin, activeSheet.width, activeSheet.height])

  const updatePiece = (id, field, value) => {
    setPieces((prev) => prev.map((piece) => (piece.id === id ? { ...piece, [field]: value } : piece)))
  }

  const hasInvalid = invalidPieces.length > 0 || optimization.unplacedPieces.length > 0

  const handleImport = () => {
    const imported = parseImportedPieces(importText)
    if (!imported.length) return
    setPieces(imported)
  }

  const handleFileImport = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return

    const text = await file.text()
    const imported = parseImportedPieces(text)
    if (!imported.length) return

    setPieces(imported)
  }

  const handleExportCsv = () => {
    const csv = buildCsvFromPieces(pieces)
    downloadTextFile('piezas_melamina.csv', csv, 'text/csv;charset=utf-8')
  }

  const handleExportReport = () => {
    const lines = [
      'REPORTE OPERATIVO - OPTIMIZADOR DE CORTE',
      `Proyecto: ${projectName}`,
      `Estrategia: ${activeStrategy.name}`,
      `Lamina activa: ${activeSheet.width} x ${activeSheet.height} mm`,
      `Margen de sierra: ${sawMargin} mm`,
      `Piezas totales: ${optimization.totalPieces}`,
      `Laminas necesarias: ${optimization.sheets.length}`,
      `Desperdicio: ${optimization.waste}%`,
      `Cortes estimados: ${optimization.estimatedCuts}`,
      `Corte lineal total: ${(optimization.totalLinearCut / 1000).toFixed(2)} m`,
      '',
      'PIEZAS NUMERADAS',
      ...optimization.productionPieces.map(
        (piece) => `${piece.code};Lamina ${piece.sheetId};${piece.label};${piece.width} x ${piece.height};${piece.rotated ? 'Rotada' : 'Original'}`
      ),
      '',
      'SECUENCIA DE CORTE',
      ...optimization.productionSequence.map(
        (step) => `${step.step};Lamina ${step.sheetId};${step.type};${step.description};${step.length} mm`
      ),
      '',
      'JSON_PROJECT_DATA_START',
      JSON.stringify({
        version: 1,
        projectName,
        sawMargin,
        activeSheet,
        strategy: activeStrategy,
        pieces,
      }),
      'JSON_PROJECT_DATA_END',
    ]

    downloadTextFile(
      `${projectName.replace(/\s+/g, '_')}_reporte_operativo.txt`,
      lines.join('\n')
    )
  }

  const handleInstall = async () => {
    if (!installPrompt) return
    installPrompt.prompt()
    await installPrompt.userChoice
    setInstallPrompt(null)
  }

  const saveProject = () => {
    const projectData = {
      id: Date.now(),
      projectName,
      pieces,
      sawMargin,
      activeSheet,
      createdAt: new Date().toISOString(),
    }

    const updatedProjects = [projectData, ...savedProjects]
    setSavedProjects(updatedProjects)
    localStorage.setItem('melamine-projects', JSON.stringify(updatedProjects))
  }

  const loadProject = (project) => {
    setProjectName(project.projectName)
    setPieces(project.pieces)
    setSawMargin(project.sawMargin)

    if (project.activeSheet) {
      setCustomSheet(project.activeSheet)
      setCustomSheetEnabled(true)
    }

    setMobileMenuOpen(false)
  }

  const handleProjectFileImport = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return

    const text = await file.text()

    const start = text.indexOf('JSON_PROJECT_DATA_START')
    const end = text.indexOf('JSON_PROJECT_DATA_END')

    if (start === -1 || end === -1) return

    const jsonText = text
      .slice(start + 'JSON_PROJECT_DATA_START'.length, end)
      .trim()

    try {
      const data = JSON.parse(jsonText)

      setProjectName(data.projectName || 'Proyecto Recuperado')
      setPieces(data.pieces || [])
      setSawMargin(data.sawMargin || 3)

      if (data.activeSheet) {
        setCustomSheet(data.activeSheet)
        setCustomSheetEnabled(true)
      }
    } catch {
      console.warn('No fue posible interpretar el proyecto')
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 print:bg-white">
      <div className="mx-auto max-w-7xl px-3 sm:px-4 lg:px-6 py-4 sm:py-6">
        <div className="mb-4 sm:mb-6 rounded-3xl bg-slate-900 text-white p-4 sm:p-5 shadow-sm">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold">Optimizador de Corte</h1>
              <p className="text-slate-300 text-sm sm:text-base mt-1">
                Web responsive para escritorio, tableta y celular.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {installPrompt ? (
                <button
                  onClick={handleInstall}
                  className="rounded-xl bg-white text-slate-900 px-4 py-2 text-sm font-semibold"
                >
                  Instalar app
                </button>
              ) : null}
              <button
                onClick={handleExportReport}
                className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold"
              >
                Exportar reporte
              </button>
              <button
                onClick={() => window.print()}
                className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold"
              >
                Imprimir / PDF
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6">
          <div className="lg:hidden mb-4 print:hidden">
            <button
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="w-full rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white"
            >
              {mobileMenuOpen ? 'Cerrar panel' : 'Abrir panel de control'}
            </button>
          </div>

          <aside className={`${mobileMenuOpen ? 'block' : 'hidden'} lg:block lg:col-span-4 xl:col-span-3 space-y-4 lg:sticky lg:top-6 self-start print:hidden`}>
            <div className="bg-white rounded-3xl shadow-sm p-4 sm:p-6 border border-slate-200">
              <SectionTitle
                title="Configuración"
                subtitle="Ajusta proyecto, material y reglas"
              />

              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    onClick={saveProject}
                    className="rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white"
                  >
                    Guardar proyecto
                  </button>

                  <button
                    onClick={() => projectImportRef.current?.click()}
                    className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700"
                  >
                    Abrir proyecto
                  </button>

                  <input
                    ref={projectImportRef}
                    type="file"
                    accept=".txt"
                    className="hidden"
                    onChange={handleProjectFileImport}
                  />
                </div>

                {savedProjects.length > 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Proyectos guardados
                    </div>

                    <div className="space-y-2 max-h-40 overflow-auto">
                      {savedProjects.slice(0, 10).map((project) => (
                        <button
                          key={project.id}
                          onClick={() => loadProject(project)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-left"
                        >
                          <div className="text-sm font-semibold text-slate-800">
                            {project.projectName}
                          </div>
                          <div className="text-xs text-slate-500">
                            {new Date(project.createdAt).toLocaleString()}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div>
                  <label className="text-sm font-medium text-slate-700 block mb-2">Proyecto</label>
                  <input
                    type="text"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    className="w-full border border-slate-300 rounded-xl px-4 py-3 text-sm"
                    placeholder="Proyecto Cliente XYZ"
                  />
                </div>

                <div>
                  <label className="text-sm font-medium text-slate-700 block mb-2">Importar lista</label>
                  <textarea
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder={'qty,name,width_mm,height_mm,rotation,grain\n2,Laterales,1800,300,false,Horizontal'}
                    className="w-full min-h-32 border border-slate-300 rounded-xl px-4 py-3 text-sm"
                  />
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      onClick={handleImport}
                      className="rounded-xl bg-blue-900 px-4 py-2 text-sm font-semibold text-white"
                    >
                      Importar
                    </button>
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                    >
                      Archivo
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,.txt,.tsv"
                      className="hidden"
                      onChange={handleFileImport}
                    />
                  </div>
                  <p className="mt-2 text-xs text-slate-500 leading-relaxed">
                    Puedes pegar filas desde Excel o subir un archivo CSV/TXT.
                  </p>
                </div>

                <div>
                  <label className="text-sm font-medium text-slate-700 block mb-2">Tamaño de lámina</label>
                  <select
                    className="w-full border border-slate-300 rounded-xl px-4 py-3 text-sm"
                    value={selectedSheet.id}
                    onChange={(e) => {
                      const selected = sheetSizes.find((sheet) => sheet.id === Number(e.target.value))
                      if (selected) setSelectedSheet(selected)
                    }}
                  >
                    {sheetSizes.map((sheet) => (
                      <option key={sheet.id} value={sheet.id}>
                        {sheet.name} - {sheet.width} x {sheet.height}
                      </option>
                    ))}
                  </select>

                  <label className="mt-3 flex items-center gap-2 text-sm text-slate-600">
                    <input
                      type="checkbox"
                      checked={customSheetEnabled}
                      onChange={(e) => setCustomSheetEnabled(e.target.checked)}
                    />
                    Usar tamaño personalizado
                  </label>

                  {customSheetEnabled ? (
                    <div className="grid grid-cols-2 gap-3 mt-3">
                      <div>
                        <label className="text-xs text-slate-500 block mb-1">Ancho</label>
                        <input
                          type="number"
                          min={1}
                          value={customSheet.width}
                          onChange={(e) =>
                            setCustomSheet((prev) => ({
                              ...prev,
                              width: Math.max(1, Number(e.target.value)),
                            }))
                          }
                          className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-slate-500 block mb-1">Alto</label>
                        <input
                          type="number"
                          min={1}
                          value={customSheet.height}
                          onChange={(e) =>
                            setCustomSheet((prev) => ({
                              ...prev,
                              height: Math.max(1, Number(e.target.value)),
                            }))
                          }
                          className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
                        />
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-sm font-medium text-slate-700 block mb-2">Grosor</label>
                    <input type="number" defaultValue={18} className="w-full border border-slate-300 rounded-xl px-4 py-3 text-sm" />
                  </div>
                  <div>
                    <label className="text-sm font-medium text-slate-700 block mb-2">Margen Sierra</label>
                    <input
                      type="number"
                      min={0}
                      value={sawMargin}
                      onChange={(e) => setSawMargin(Math.max(0, Number(e.target.value)))}
                      className="w-full border border-slate-300 rounded-xl px-4 py-3 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    onClick={handleExportCsv}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                  >
                    Exportar CSV
                  </button>
                  <button
                    onClick={handleExportReport}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                  >
                    Reporte TXT
                  </button>
                  <button
                    onClick={() => window.print()}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                  >
                    PDF
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-3xl shadow-sm p-4 sm:p-6 border border-slate-200">
              <SectionTitle
                title="Piezas"
                subtitle="Edición rápida y control de cantidades"
                right={<div className="rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700">{optimization.totalPieces} piezas</div>}
              />

              <div className="space-y-4 max-h-[70vh] overflow-auto pr-1 sm:pr-2">
                {pieces.map((piece) => {
                  const isInvalid = piece.width <= 0 || piece.height <= 0 || piece.qty <= 0

                  return (
                    <div
                      key={piece.id}
                      className={`rounded-2xl border p-4 ${isInvalid ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}
                    >
                      <input
                        type="text"
                        value={piece.name}
                        onChange={(e) => updatePiece(piece.id, 'name', e.target.value)}
                        className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800"
                      />

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 block text-xs text-slate-500">Ancho</label>
                          <input
                            type="number"
                            min={1}
                            value={piece.width}
                            onChange={(e) => updatePiece(piece.id, 'width', Math.max(1, Number(e.target.value)))}
                            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs text-slate-500">Alto</label>
                          <input
                            type="number"
                            min={1}
                            value={piece.height}
                            onChange={(e) => updatePiece(piece.id, 'height', Math.max(1, Number(e.target.value)))}
                            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                          />
                        </div>
                      </div>

                      <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                        <div className="rounded-xl bg-slate-50 p-2">
                          <span className="block text-slate-500">Rotación</span>
                          <span className="font-medium text-slate-800">{piece.rotation ? 'Permitida' : 'Bloqueada'}</span>
                        </div>
                        <div className="rounded-xl bg-slate-50 p-2">
                          <span className="block text-slate-500">Veta</span>
                          <span className="font-medium text-slate-800">{piece.grain}</span>
                        </div>
                      </div>

                      <div className="mt-3 flex items-center gap-2">
                        <label className="flex-1 text-xs text-slate-500">
                          Cantidad
                          <input
                            type="number"
                            min={1}
                            value={piece.qty}
                            onChange={(e) => updatePiece(piece.id, 'qty', Math.max(1, Number(e.target.value)))}
                            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                          />
                        </label>
                        <button
                          onClick={() => setPieces((prev) => prev.filter((current) => current.id !== piece.id))}
                          className="self-end rounded-xl border border-red-200 px-4 py-2 text-sm font-semibold text-red-700"
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>

              <button
                onClick={() => {
                  setPieces((prev) => [
                    ...prev,
                    {
                      id: Date.now(),
                      name: `Nueva Pieza ${prev.length + 1}`,
                      width: 500,
                      height: 500,
                      qty: 1,
                      rotation: true,
                      grain: 'Horizontal',
                    },
                  ])
                }}
                className="mt-4 w-full rounded-2xl bg-blue-900 px-4 py-3 text-sm font-semibold text-white"
              >
                + Agregar pieza
              </button>
            </div>
          </aside>

          <main className="lg:col-span-8 xl:col-span-9 space-y-4 sm:space-y-6">
            {hasInvalid ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-medium text-red-800">
                Hay piezas inválidas o piezas que no caben en la lámina seleccionada.
              </div>
            ) : null}

            <section className="bg-white rounded-3xl shadow-sm border border-slate-200 p-4 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm text-slate-500 mb-1">Estrategia activa</p>
                  <h3 className="text-2xl font-bold text-slate-800">{activeStrategy.name}</h3>
                  <p className="text-sm text-slate-500 mt-1">{activeStrategy.detail}</p>
                </div>
                <div className="inline-flex w-fit rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                  {activeStrategy.tag}
                </div>
              </div>
            </section>

            <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 sm:gap-4">
              <MetricCard title="Láminas" value={optimization.sheets.length} />
              <MetricCard title="Uso Material" value={`${optimization.usage}%`} subtext="Aprovechamiento global" />
              <MetricCard title="Desperdicio" value={`${optimization.waste}%`} subtext="Meta: minimizar sobrante" />
              <MetricCard title="Piezas" value={optimization.totalPieces} />
              <MetricCard title="Cortes" value={optimization.estimatedCuts} subtext={`${(optimization.totalLinearCut / 1000).toFixed(2)} m lineales`} />
            </section>

            <section className="bg-white rounded-3xl shadow-sm border border-slate-200 p-4 sm:p-6">
              <SectionTitle
                title="Distribución Visual"
                subtitle="Acomodo automático optimizado para producción"
                right={<div className="rounded-xl bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900">{activeSheet.width} x {activeSheet.height}</div>}
              />

              <div className="overflow-x-auto rounded-3xl border border-dashed border-slate-300 bg-slate-50 p-4 sm:p-6">
                <div
                  className="relative mx-auto rounded-2xl border-4 border-slate-800 bg-white shadow-inner"
                  style={{
                    width: Math.max(320, activeSheet.width * 0.18),
                    height: Math.max(260, activeSheet.height * 0.18),
                    minWidth: activeSheet.width * 0.18,
                    minHeight: activeSheet.height * 0.18,
                  }}
                >
                  {optimization.sheets[0]?.placements.map((piece) => (
                    <div
                      key={piece.uniqueId}
                      className={`absolute flex items-center justify-center overflow-hidden rounded-lg border border-slate-700 text-center font-medium ${piece.rotated ? 'bg-violet-100 text-violet-900' : 'bg-blue-100 text-slate-800'}`}
                      style={{
                        left: piece.x * 0.18,
                        top: piece.y * 0.18,
                        width: piece.drawWidth * 0.18,
                        height: piece.drawHeight * 0.18,
                        fontSize: 10,
                      }}
                    >
                      <div className="leading-tight px-1">
                        <div>{piece.name}</div>
                        <div>
                          {piece.width} x {piece.height}
                          {piece.rotated ? ' ↻' : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-6">
              <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-4 sm:p-6">
                <SectionTitle title="Resumen Ejecutivo" subtitle="Indicadores clave del proyecto" />
                <div className="overflow-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left">
                        <th className="pb-3 font-semibold text-slate-700">Indicador</th>
                        <th className="pb-3 font-semibold text-slate-700 text-right sm:text-left">Resultado</th>
                      </tr>
                    </thead>
                    <tbody>
                      <SummaryRow label="Proyecto" value={projectName} />
                      <SummaryRow label="Tamaño Lámina" value={`${activeSheet.width} x ${activeSheet.height}`} />
                      <SummaryRow label="Área Utilizada" value={`${optimization.usage}%`} />
                      <SummaryRow label="Desperdicio" value={`${optimization.waste}%`} />
                      <SummaryRow label="Margen Sierra" value={`${sawMargin} mm`} />
                      <SummaryRow label="Piezas sin ubicar" value={optimization.unplacedPieces.length} />
                      <SummaryRow label="Cortes estimados" value={optimization.estimatedCuts} />
                      <SummaryRow label="Corte lineal total" value={`${(optimization.totalLinearCut / 1000).toFixed(2)} m`} />
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-4 sm:p-6">
                <SectionTitle
                  title="Secuencia de corte sugerida"
                  subtitle="Orden de trabajo para taller"
                  right={<div className="rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700">{optimization.productionSequence.length} pasos</div>}
                />

                <div className="overflow-auto max-h-[360px] rounded-2xl border border-slate-200">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-slate-50">
                      <tr className="border-b border-slate-200 text-left">
                        <th className="p-3 font-semibold text-slate-700">Paso</th>
                        <th className="p-3 font-semibold text-slate-700">Lámina</th>
                        <th className="p-3 font-semibold text-slate-700">Tipo</th>
                        <th className="p-3 font-semibold text-slate-700">Descripción</th>
                        <th className="p-3 font-semibold text-slate-700">Longitud</th>
                      </tr>
                    </thead>
                    <tbody>
                      {optimization.productionSequence.length > 0 ? (
                        optimization.productionSequence.map((step) => (
                          <tr key={`${step.sheetId}-${step.step}-${step.type}`} className="border-b border-slate-100 last:border-b-0">
                            <td className="p-3 text-slate-600">{step.step}</td>
                            <td className="p-3 font-medium text-slate-800">{step.sheetId}</td>
                            <td className="p-3 capitalize text-slate-600">{step.type}</td>
                            <td className="p-3 text-slate-600">{step.description}</td>
                            <td className="p-3 text-slate-600">{step.length} mm</td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td className="p-4 text-slate-500" colSpan={5}>
                            Aún no hay pasos de corte generados.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            <section className="bg-white rounded-3xl shadow-sm border border-slate-200 p-4 sm:p-6">
              <SectionTitle
                title="Reporte operativo"
                subtitle="Lista numerada para taller y despacho"
                right={<div className="rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700">{optimization.productionPieces.length} líneas</div>}
              />

              <div className="overflow-auto max-h-[320px] rounded-2xl border border-slate-200">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-slate-50">
                    <tr className="border-b border-slate-200 text-left">
                      <th className="p-3 font-semibold text-slate-700">Código</th>
                      <th className="p-3 font-semibold text-slate-700">Lámina</th>
                      <th className="p-3 font-semibold text-slate-700">Pieza</th>
                      <th className="p-3 font-semibold text-slate-700">Medida</th>
                      <th className="p-3 font-semibold text-slate-700">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {optimization.productionPieces.length > 0 ? (
                      optimization.productionPieces.map((piece) => (
                        <tr key={piece.code} className="border-b border-slate-100 last:border-b-0">
                          <td className="p-3 font-medium text-slate-800">{piece.code}</td>
                          <td className="p-3 text-slate-600">{piece.sheetId}</td>
                          <td className="p-3 text-slate-600">{piece.label}</td>
                          <td className="p-3 text-slate-600">{piece.width} x {piece.height}</td>
                          <td className="p-3 text-slate-600">{piece.rotated ? 'Rotada' : 'Original'}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td className="p-4 text-slate-500" colSpan={5}>
                          Sin piezas para reportar.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {optimization.unplacedPieces.length > 0 ? (
              <section className="rounded-3xl border border-amber-200 bg-amber-50 p-4 sm:p-6">
                <h2 className="text-xl font-bold text-amber-900 mb-3">Piezas pendientes</h2>
                <p className="text-sm text-amber-800 mb-4">
                  Estas piezas no pudieron ubicarse en la lámina actual y deberían revisarse con otra medida o un material más grande.
                </p>
                <div className="space-y-2 text-sm text-amber-900">
                  {optimization.unplacedPieces.map((piece) => (
                    <div key={piece.uniqueId} className="rounded-xl border border-amber-100 bg-white/80 px-3 py-2">
                      {piece.name} — {piece.width} x {piece.height}
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </main>
        </div>
      </div>
    </div>
  )
}
