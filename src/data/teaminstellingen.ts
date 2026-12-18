// Teams-instellingen van een sjabloon: standaardwaarden, de schakelaars in de editor, de kolommen in Dataverse en de
// vorm waarin Microsoft Graph ze verwacht bij het aanmaken van een team (POST /teams).
import type { Schakelaar, Teaminstellingen } from '../types'

/** De standaardinstellingen van Teams zelf; een nieuw sjabloon begint hiermee. */
export const STANDAARD_INSTELLINGEN: Teaminstellingen = {
  zichtbaarheid: 'prive',
  ledenKanalenBeheren: true,
  ledenPrivekanalen: true,
  ledenKanalenVerwijderen: true,
  ledenApps: true,
  ledenTabbladen: true,
  ledenConnectors: true,
  gastenKanalenBeheren: false,
  gastenKanalenVerwijderen: false,
  berichtenBewerken: true,
  berichtenVerwijderen: true,
  eigenaarBerichtenVerwijderen: true,
  teamVermeldingen: true,
  kanaalVermeldingen: true,
  giphy: true,
  giphyFilter: 'gemiddeld',
  stickers: true,
  aangepasteMemes: true,
}

export interface SchakelaarDef {
  key: Schakelaar
  label: string
  uitleg?: string
  /** Logische naam van de ja/nee-kolom in zs_teamsjabloon. */
  kolom: string
}

export const INSTELLING_GROEPEN: { titel: string; uitleg: string; items: SchakelaarDef[] }[] = [
  {
    titel: 'Leden mogen',
    uitleg: 'Wat gewone leden van het team mogen. Eigenaren mogen dit altijd.',
    items: [
      { key: 'ledenKanalenBeheren', label: 'Kanalen maken en bewerken', kolom: 'zs_ledenkanalenbeheren' },
      { key: 'ledenPrivekanalen', label: 'Privékanalen maken', kolom: 'zs_ledenprivekanalen' },
      { key: 'ledenKanalenVerwijderen', label: 'Kanalen verwijderen en herstellen', kolom: 'zs_ledenkanalenverwijderen' },
      { key: 'ledenApps', label: 'Apps toevoegen en verwijderen', kolom: 'zs_ledenapps' },
      { key: 'ledenTabbladen', label: 'Tabbladen maken, bewerken en verwijderen', kolom: 'zs_ledentabbladen' },
      { key: 'ledenConnectors', label: 'Connectors beheren', kolom: 'zs_ledenconnectors' },
    ],
  },
  {
    titel: 'Gasten mogen',
    uitleg: 'Geldt alleen als er gasten van buiten het ziekenhuis in het team zitten.',
    items: [
      { key: 'gastenKanalenBeheren', label: 'Kanalen maken en bewerken', kolom: 'zs_gastenkanalenbeheren' },
      { key: 'gastenKanalenVerwijderen', label: 'Kanalen verwijderen', kolom: 'zs_gastenkanalenverwijderen' },
    ],
  },
  {
    titel: 'Berichten',
    uitleg: 'Wat er met berichten in de kanalen mag.',
    items: [
      { key: 'berichtenBewerken', label: 'Gebruikers mogen hun eigen berichten bewerken', kolom: 'zs_berichtenbewerken' },
      { key: 'berichtenVerwijderen', label: 'Gebruikers mogen hun eigen berichten verwijderen', kolom: 'zs_berichtenverwijderen' },
      { key: 'eigenaarBerichtenVerwijderen', label: 'Eigenaren mogen alle berichten verwijderen', kolom: 'zs_eigenaarberichtenverwijderen' },
      { key: 'teamVermeldingen', label: '@team-vermeldingen', uitleg: 'Een melding aan iedereen in het team.', kolom: 'zs_teamvermeldingen' },
      { key: 'kanaalVermeldingen', label: '@kanaal-vermeldingen', uitleg: 'Een melding aan iedereen die het kanaal volgt.', kolom: 'zs_kanaalvermeldingen' },
    ],
  },
  {
    titel: 'Leuke extra’s',
    uitleg: 'GIF’s, stickers en memes in gesprekken.',
    items: [
      { key: 'giphy', label: 'GIF’s', kolom: 'zs_giphy' },
      { key: 'stickers', label: 'Stickers en memes', kolom: 'zs_stickers' },
      { key: 'aangepasteMemes', label: 'Eigen memes uploaden', kolom: 'zs_aangepastememes' },
    ],
  },
]

export const ALLE_SCHAKELAARS: SchakelaarDef[] = INSTELLING_GROEPEN.flatMap((g) => g.items)

/** Keuzes in Dataverse. */
export const ZICHTBAARHEID_WAARDE = { prive: 100000000, openbaar: 100000001 } as const
export const GIPHY_FILTER_WAARDE = { gemiddeld: 100000000, streng: 100000001 } as const

/** De instellingen zoals Graph ze verwacht bij POST /teams. Deze vorm komt als kopie in zs_teaminstellingen. */
export interface GraphTeaminstellingen {
  visibility: 'private' | 'public'
  memberSettings: {
    allowCreateUpdateChannels: boolean
    allowCreatePrivateChannels: boolean
    allowDeleteChannels: boolean
    allowAddRemoveApps: boolean
    allowCreateUpdateRemoveTabs: boolean
    allowCreateUpdateRemoveConnectors: boolean
  }
  guestSettings: { allowCreateUpdateChannels: boolean; allowDeleteChannels: boolean }
  messagingSettings: {
    allowUserEditMessages: boolean
    allowUserDeleteMessages: boolean
    allowOwnerDeleteMessages: boolean
    allowTeamMentions: boolean
    allowChannelMentions: boolean
  }
  funSettings: {
    allowGiphy: boolean
    giphyContentRating: 'moderate' | 'strict'
    allowStickersAndMemes: boolean
    allowCustomMemes: boolean
  }
}

export const naarGraph = (i: Teaminstellingen): GraphTeaminstellingen => ({
  visibility: i.zichtbaarheid === 'openbaar' ? 'public' : 'private',
  memberSettings: {
    allowCreateUpdateChannels: i.ledenKanalenBeheren,
    allowCreatePrivateChannels: i.ledenPrivekanalen,
    allowDeleteChannels: i.ledenKanalenVerwijderen,
    allowAddRemoveApps: i.ledenApps,
    allowCreateUpdateRemoveTabs: i.ledenTabbladen,
    allowCreateUpdateRemoveConnectors: i.ledenConnectors,
  },
  guestSettings: {
    allowCreateUpdateChannels: i.gastenKanalenBeheren,
    allowDeleteChannels: i.gastenKanalenVerwijderen,
  },
  messagingSettings: {
    allowUserEditMessages: i.berichtenBewerken,
    allowUserDeleteMessages: i.berichtenVerwijderen,
    allowOwnerDeleteMessages: i.eigenaarBerichtenVerwijderen,
    allowTeamMentions: i.teamVermeldingen,
    allowChannelMentions: i.kanaalVermeldingen,
  },
  funSettings: {
    allowGiphy: i.giphy,
    giphyContentRating: i.giphyFilter === 'streng' ? 'strict' : 'moderate',
    allowStickersAndMemes: i.stickers,
    allowCustomMemes: i.aangepasteMemes,
  },
})

/** Iconen die je bij een sjabloon kunt kiezen (namen uit components/Icon). */
export const SJABLOON_ICONEN = ['project', 'kennis', 'overleg', 'samenwerking', 'teams', 'board', 'list', 'bolt', 'hash', 'lock', 'user', 'archive']
