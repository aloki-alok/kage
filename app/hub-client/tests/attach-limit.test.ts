import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_ATTACHMENTS as attached } from '../../design/guard.ts'
import { MAX_ATTACHMENTS as accepted } from '../../../src/core/app-contract.ts'

test('Kage accepts as many files as the app lets a person attach', () => assert.equal(accepted, attached))
