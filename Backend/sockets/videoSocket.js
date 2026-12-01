const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Patient = require('../model/patient');
const Doctor = require('../model/doctor');
const Appointment = require('../model/appointment');

async function findByUsername(username) {
  let doc = await Doctor.findOne({ username, deletionScheduledFor: null })
    .select('username role displayName profilePic password');
  if (doc) return doc;
  return Patient.findOne({ username, deletionScheduledFor: null })
    .select('username role displayName profilePic password');
}

function initVideoSocket(io) {
  io.on('connection', (socket) => {
    console.log(`[Socket.IO] Client connected: ${socket.id}`);
    socket.consultationRooms = new Set();
    socket.isScreenSharing = false;
    socket.isMuted = false;

    socket.on('join-room', async ({ roomId, username, displayName, isVideoOff, isMuted, token } = {}) => {
      if (!roomId || !username || socket.consultationRooms.has(roomId)) return;
      try {
        const user = await findByUsername(username);
        if (!user || !['user', 'patient', 'doctor'].includes(user.role)) {
          socket.emit('room-error', {
            message: 'An active account is required to join this consultation.',
          });
          return;
        }

        if (socket.handshake && user.password) {
          const authToken = token || socket.handshake.auth?.token;
          if (!authToken) {
            socket.emit('room-error', {
              message: 'Sign in again to join this consultation.',
            });
            return;
          }
          try {
            const verified = jwt.verify(authToken, user.password);
            if (!verified || verified.sub !== user._id.toString()) {
              socket.emit('room-error', {
                message: 'Invalid or expired consultation session.',
              });
              return;
            }
          } catch {
            socket.emit('room-error', {
              message: 'Invalid or expired consultation session.',
            });
            return;
          }
        }

        socket.consultationRooms.add(roomId);
        socket.username = user.username;
        socket.role = user.role;
        socket.displayName =
          displayName || user.displayName || (user.role === 'doctor' ? `Dr. ${user.username}` : user.username);
        socket.profilePic = user.profilePic || '';
        socket.isVideoOff = Boolean(isVideoOff);
        socket.isMuted = Boolean(isMuted);
        socket.join(roomId);

        const clientsInRoom = io.sockets.adapter.rooms.get(roomId);
        const existingUsers = [];
        if (clientsInRoom) {
          for (const clientId of clientsInRoom) {
            if (clientId === socket.id) continue;
            const clientSocket = io.sockets.sockets.get(clientId);
            if (clientSocket) {
              existingUsers.push({
                socketId: clientId,
                username: clientSocket.username,
                role: clientSocket.role,
                displayName: clientSocket.displayName,
                profilePic: clientSocket.profilePic || '',
                isVideoOff: Boolean(clientSocket.isVideoOff),
                isMuted: Boolean(clientSocket.isMuted),
                isScreenSharing: Boolean(clientSocket.isScreenSharing),
              });
            }
          }
        }

        socket.emit('all-users', existingUsers);
        socket.emit('participant-profile-picture', {
          profilePic: socket.profilePic,
        });
        if (mongoose.isValidObjectId(roomId)) {
          try {
            const appt = await Appointment.findById(roomId).select('chatMessages').lean();
            if (Array.isArray(appt?.chatMessages) && appt.chatMessages.length > 0) {
              socket.emit('chat-history', appt.chatMessages);
            }
          } catch {
          }
        }
        socket.to(roomId).emit('user-connected', {
          socketId: socket.id,
          username: socket.username,
          role: socket.role,
          displayName: socket.displayName,
          profilePic: socket.profilePic,
          isVideoOff: socket.isVideoOff,
          isMuted: socket.isMuted,
          isScreenSharing: socket.isScreenSharing,
        });
        console.log(`[Socket.IO] ${socket.displayName} (${socket.role}) joined room: ${roomId}`);
      } catch (error) {
        console.error('[Socket.IO] Failed to validate consultation participant:', error);
        socket.emit('room-error', {
          message: 'Could not validate your consultation account.',
        });
      }
    });

    socket.on('signal-offer', ({ to, offer } = {}) => {
      if (!to || !offer || socket.consultationRooms.size === 0) return;
      io.to(to).emit('signal-offer', {
        from: socket.id,
        offer,
        fromUser: socket.username,
        fromRole: socket.role,
        fromName: socket.displayName,
        fromProfilePic: socket.profilePic || '',
        fromVideoOff: Boolean(socket.isVideoOff),
        fromMuted: Boolean(socket.isMuted),
      });
    });

    socket.on('signal-answer', ({ to, answer } = {}) => {
      if (!to || !answer || socket.consultationRooms.size === 0) return;
      io.to(to).emit('signal-answer', {
        from: socket.id,
        answer,
      });
    });

    socket.on('ice-candidate', ({ to, candidate } = {}) => {
      if (!to || !candidate || socket.consultationRooms.size === 0) return;
      io.to(to).emit('ice-candidate', {
        from: socket.id,
        candidate,
      });
    });

    socket.on('send-chat-message', ({ roomId, message } = {}) => {
      if (!roomId || !socket.consultationRooms.has(roomId)) return;
      const trimmed = typeof message === 'string' ? message.trim() : '';
      if (!trimmed) return;
      const chatPayload = {
        id: Date.now() + Math.random().toString(36).substring(2, 7),
        message: trimmed.slice(0, 2000),
        senderName: socket.displayName,
        senderUsername: socket.username,
        senderRole: socket.role,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      io.to(roomId).emit('receive-chat-message', chatPayload);
      if (mongoose.isValidObjectId(roomId)) {
        Appointment.updateOne(
          { _id: roomId },
          { $push: { chatMessages: { $each: [chatPayload], $slice: -200 } } }
        ).catch(() => {});
      }
    });

    socket.on('toggle-audio', ({ roomId, isMuted } = {}) => {
      if (roomId && socket.consultationRooms.has(roomId)) {
        socket.isMuted = Boolean(isMuted);
        socket.to(roomId).emit('user-toggle-audio', {
          socketId: socket.id,
          isMuted: socket.isMuted,
        });
      }
    });

    socket.on('toggle-video', ({ roomId, isVideoOff } = {}) => {
      if (roomId && socket.consultationRooms.has(roomId)) {
        socket.isVideoOff = Boolean(isVideoOff);
        socket.to(roomId).emit('user-toggle-video', {
          socketId: socket.id,
          isVideoOff: socket.isVideoOff,
        });
      }
    });

    socket.on('toggle-screen-share', ({ roomId, isScreenSharing } = {}) => {
      if (!roomId || !socket.consultationRooms.has(roomId)) return;
      socket.isScreenSharing = Boolean(isScreenSharing);
      socket.to(roomId).emit('user-toggle-screen-share', {
        socketId: socket.id,
        isScreenSharing: socket.isScreenSharing,
      });
    });

    const handleLeave = (requestedRoomId) => {
      const roomIds = requestedRoomId
        ? [requestedRoomId]
        : [...socket.consultationRooms];

      roomIds.forEach((roomId) => {
        if (!socket.consultationRooms.has(roomId)) return;

        socket.to(roomId).emit('user-disconnected', {
          socketId: socket.id,
          username: socket.username,
          displayName: socket.displayName,
        });
        socket.leave(roomId);
        socket.consultationRooms.delete(roomId);
        socket.isScreenSharing = false;
        console.log(`[Socket.IO] ${socket.displayName} left room: ${roomId}`);
      });
    };

    socket.on('end-call', async ({ roomId } = {}, acknowledge = () => {}) => {
      if (!roomId || !socket.consultationRooms.has(roomId)) {
        acknowledge({ error: 'You are not in this consultation.' });
        return;
      }
      let isDoctor = socket.role === 'doctor';
      if (!isDoctor && socket.username) {
        const doc = await Doctor.findOne({ username: socket.username, deletionScheduledFor: null }).select('_id');
        if (doc) isDoctor = true;
      }
      if (!isDoctor) {
        acknowledge({ error: 'Only the doctor can end the consultation for everyone.' });
        return;
      }
      try {
        socket.to(roomId).emit('room-ended', { endedBy: socket.displayName });
        const clientsInRoom = io.sockets.adapter.rooms.get(roomId);
        if (clientsInRoom) {
          for (const clientId of [...clientsInRoom]) {
            if (clientId === socket.id) continue;
            const clientSocket = io.sockets.sockets.get(clientId);
            if (clientSocket) {
              clientSocket.leave(roomId);
              clientSocket.consultationRooms?.delete(roomId);
              clientSocket.isScreenSharing = false;
            }
          }
        }
        handleLeave(roomId);
        acknowledge({ ok: true });
      } catch (error) {
        console.error('[Socket.IO] Failed to end consultation:', error);
        acknowledge({ error: 'Could not end this consultation.' });
      }
    });

    socket.on('leave-room', handleLeave);
    socket.on('disconnect', () => handleLeave());
  });
}

module.exports = initVideoSocket;
