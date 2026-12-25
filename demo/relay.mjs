import {createWsRelayServer} from '@trystero-p2p/ws-relay/server'
const server=createWsRelayServer({host:'127.0.0.1',port:3002})
await server.ready
console.log('Loopback signalling available on ws://127.0.0.1:3002')
