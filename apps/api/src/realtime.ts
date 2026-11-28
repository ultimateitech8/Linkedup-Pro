import type { Server as HttpServer } from 'node:http';
import { fromNodeHeaders } from 'better-auth/node';
import { Server } from 'socket.io';
import { appOrigin, auth, canUseAccount, isAccountSuspended } from './database.js';

let realtime: Server | undefined;

export function attachRealtime(server: HttpServer) {
  const io = new Server(server, { path: '/api/realtime' });
  io.use(async (socket, next) => {
    try {
      const origin = socket.request.headers.origin;
      if (origin && origin !== appOrigin) return next(new Error('Invalid origin'));
      const session = await auth.api.getSession({ headers: fromNodeHeaders(socket.request.headers) });
      if (!session || !canUseAccount(session.user) || await isAccountSuspended(session.user.id)) return next(new Error('Sign in to connect'));
      socket.data.userId = session.user.id;
      socket.data.sessionId = session.session.id;
      next();
    } catch {
      next(new Error('Could not verify the session'));
    }
  });
  io.on('connection', (socket) => {
    void socket.join(`member:${socket.data.userId}`);
    void socket.join(`session:${socket.data.sessionId}`);
  });
  realtime = io;
}

export function notifyMember(id: string) {
  realtime?.to(`member:${id}`).emit('dashboard:changed');
}

export function notifyInbox(id: string) {
  realtime?.to(`member:${id}`).emit('inbox:changed');
}

export function inboxOnline(id: string) {
  return Boolean(realtime?.sockets.adapter.rooms.get(`member:${id}`)?.size);
}

export function disconnectMember(id: string) {
  realtime?.in(`member:${id}`).disconnectSockets(true);
}

export function disconnectSession(id: string) {
  realtime?.in(`session:${id}`).disconnectSockets(true);
}
