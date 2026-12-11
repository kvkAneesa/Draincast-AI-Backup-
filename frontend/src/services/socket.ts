import { io, Socket } from 'socket.io-client';
import { SOCKET_URL } from './api';

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      autoConnect: Boolean(localStorage.getItem('draincast_token')),
      auth: (cb) => {
        cb({ token: localStorage.getItem('draincast_token') || '' });
      },
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
    });
  } else if (!socket.connected && localStorage.getItem('draincast_token')) {
    socket.connect();
  }
  return socket;
}

export function refreshSocketAuth(): void {
  if (!socket) {
    if (localStorage.getItem('draincast_token')) {
      getSocket();
    }
    return;
  }
  socket.disconnect();
  if (localStorage.getItem('draincast_token')) {
    socket.connect();
  }
}

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
