const YES = 'y|yes|yep|yeah|yup|ok|okay|sure|approve|approved|go|lgtm|proceed'
const THUMB = ':(?:\\+1|thumbsup|white_check_mark):(?::skin-tone-\\d:)?|👍\\p{Emoji_Modifier}?|✅'
const GO_ON = `${YES}|allow|ahead(?: and (?:do|run|merge|ship))?|do|run|merge|ship|for|it|this|that|the|pr|now|fine|cool|please|pls|thanks|thank you|thx|ty|bro|kage|${THUMB}`
const SAID_YES = new RegExp(`^(?:${YES}|(?:do|run|ship|merge) it|${THUMB})(?:[\\s,.!…–-]+(?:${GO_ON}))*(?:[\\s,.!]+once(?:[\\s,.!]+(?:please|pls|thanks))?)?[\\s.!…]*$`, 'iu')
const SAID_NO = /^(?:n|no|nope|nah|deny|don't|do not|not now)(?:[ ,]+(?:don't|do not|run it|do it|please|pls|thanks|thank you|kage|once))*[.!]*$/i
const BARE_YES = new RegExp(`^(?:${YES}|${THUMB})(?:[ ,]+(?:please|pls|kage|${THUMB}))*[.!]*$`, 'iu')

const POLITE = '(?:[ ,]+(?:please|pls|kage))*[.!]*$'
const ACT = '(?:go ahead|do it|run it|go for it)'
const NAMED_YES = new RegExp(`^(?:(?:yes|yep|yeah|yup|ok|okay|sure)[ ,]+${ACT}|${ACT}|approve|approved)${POLITE}`, 'i')
const NAMED_NO = new RegExp(`^(?:(?:no|nope|nah)[ ,]+)?(?:(?:don't|do not) (?:run|do) it|deny)${POLITE}`, 'i')

const KEPT = /^(?:y|yes|yep|yeah|yup|ok|okay|sure|approve|approved|go|n|no|nope|nah|deny)(?:[,. ]+once)?[.!]?$/i
const ALWAYS = /^always(?:,? (?:allow|allow it|fine|ok))?[.!]?$/i

export type Said = 'yes' | 'no' | undefined
const straight = (text: string) => text.replaceAll('’', "'").trim()
const read = (yes: RegExp, no: RegExp) => (text: string): Said => { const t = straight(text); return yes.test(t) ? 'yes' : no.test(t) ? 'no' : undefined }

export const saidUnderCard = read(SAID_YES, SAID_NO)
export const saidToKage = read(BARE_YES, SAID_NO)
export const saidInCompany = read(NAMED_YES, NAMED_NO)
export const saidToKeep = (text: string): Said => KEPT.test(straight(text)) ? saidUnderCard(text) : undefined
export const saidAlways = (text: string) => ALWAYS.test(straight(text))
