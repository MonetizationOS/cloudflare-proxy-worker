import { fetchMock, SELF } from 'cloudflare:test'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { mockOriginFetch, mockSurfaceDecisionsFetch } from './helpers'

describe('MonetizationOS Proxy', () => {
    beforeAll(() => {
        fetchMock.activate()
        fetchMock.disableNetConnect()
    })

    afterEach(() => fetchMock.assertNoPendingInterceptors())

    it.each([
        {
            originSetCookie: ['anon-session=origin-id; Path=/'],
            requestCookie: '',
            expectedIdentity: { anonymousIdentifier: 'origin-id' },
        },
        {
            originSetCookie: ['jwt-cookie=origin-jwt; Path=/'],
            requestCookie: '',
            expectedIdentity: { userJwt: 'origin-jwt', createAnonymousIdentifierFallback: true },
            expectedSetCookie: 'jwt-cookie=origin-jwt; Path=/, anon-session=response-id; Path=/; Max-Age=31536000; Secure; SameSite=Lax',
        },
        {
            originSetCookie: [],
            requestCookie: 'anon-session=request-id; Path=/',
            expectedIdentity: { anonymousIdentifier: 'request-id' },
        },
        {
            originSetCookie: ['other-cookie=other-value; Path=/'],
            requestCookie: 'anon-session=request-id; Path=/',
            expectedIdentity: { anonymousIdentifier: 'request-id' },
        },
        {
            originSetCookie: [],
            requestCookie: 'jwt-cookie=request-jwt; Path=/',
            expectedIdentity: { userJwt: 'request-jwt', createAnonymousIdentifierFallback: true },
            expectedSetCookie: 'anon-session=response-id; Path=/; Max-Age=31536000; Secure; SameSite=Lax',
        },
        {
            originSetCookie: ['anon-session=origin-id; Path=/'],
            requestCookie: 'anon-session=request-id; Path=/',
            expectedIdentity: { anonymousIdentifier: 'origin-id' },
        },
        {
            originSetCookie: [],
            requestCookie: 'anon-session=request-id; jwt-cookie=request-jwt;',
            expectedIdentity: { userJwt: 'request-jwt', createAnonymousIdentifierFallback: true },
        },
    ])('extracts identity from request - %s', async ({ originSetCookie, requestCookie, expectedIdentity, expectedSetCookie }) => {
        mockOriginFetch({
            responseHeaders: {
                'Set-Cookie': originSetCookie,
            },
        })
        const mockSurfaceDecision = mockSurfaceDecisionsFetch({
            response: {
                identity: {
                    identifier: 'response-id',
                    authType: 'anonymous',
                    isAuthenticated: false,
                    jwtClaims: {},
                },
            },
        })

        const response = await SELF.fetch(new Request('https://test.example/index.html', { headers: { Cookie: requestCookie } }))
        expect(response.status).toBe(200)

        const defaultSetCookie = originSetCookie.length ? originSetCookie.join(',') : null
        expect(response.headers.get('Set-Cookie')).toStrictEqual(expectedSetCookie ?? defaultSetCookie)
        expect(mockSurfaceDecision).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ identity: expectedIdentity }))
    })

    it('requests id and sets cookie with generated MOS ID', async () => {
        mockOriginFetch()
        const mockSurfaceDecision = mockSurfaceDecisionsFetch({
            response: {
                identity: {
                    identifier: 'response-id',
                    authType: 'anonymous',
                    isAuthenticated: false,
                    jwtClaims: {},
                },
            },
        })

        const response = await SELF.fetch(new Request('https://test.example/index.html'))
        expect(response.status).toBe(200)
        expect(await response.text()).toStrictEqual('<body><head></head><h1>Test</h1></body>')

        expect(response.headers.get('Set-Cookie')).toBe('anon-session=response-id; Path=/; Max-Age=31536000; Secure; SameSite=Lax')
        expect(mockSurfaceDecision).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ identity: { createAnonymousIdentifier: true } }),
        )
    })
})
