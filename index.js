require('dotenv').config();

const http = require("http");
const express = require("express");
const path = require("path");
const { Server } = require("socket.io");
const mongoose = require("mongoose");

const PORT = process.env.PORT || 8000;
const app = express();
const server = http.createServer(app);
const io = new Server(server);

mongoose.connect(process.env.MONGO_URL)
      .then(() => console.log("✅ MongoDB connected"))
      .catch(err => console.log("❌ DB Error:", err));

const messageSchema = new mongoose.Schema({
      room: String,
      user: String,
      text: String,
      time: String,
      type: String
});

const Message = mongoose.model("Message", messageSchema);

app.use(express.static(path.resolve("./public")));

app.get("/", (req, res) => res.sendFile(path.resolve("./public/index.html")));

const personalRooms = {};

io.on("connection", (socket) => {
      console.log("A user connected");

      socket.on("join-room", async ({ username, roomType, roomName }) => {
            socket.username = username;
            socket.roomType = roomType;

            if (roomType === "personal") {
                  const participants = personalRooms[roomName] || [];
                  if (participants.length >= 2) {
                        socket.emit("room-full", { message: "Personal chat room is full!" });
                        return;
                  }
                  participants.push(socket.id);
                  personalRooms[roomName] = participants;
                  socket.room = roomName;
            } else {
                  socket.room = roomName || "Chat Room";
            }

            socket.join(socket.room);

            try {
                  const history = await Message.find({ room: socket.room }).sort({ _id: -1 }).limit(20);
                  socket.emit("chat-history", history.reverse());
            } catch (err) {
                  console.log("Error fetching messages:", err);
            }

            socket.to(socket.room).emit("message", {
                  user: "System",
                  text: `${username} joined the ${roomType} chat.`,
            });

            socket.emit("message", {
                  user: "System",
                  text: `Welcome ${username}! You joined the ${roomType} chat.`,
            });
      });

      socket.on("user-message", async (data) => {
            const msg = {
                  room: socket.room,
                  user: socket.username,
                  text: data.text,
                  time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                  type: socket.roomType
            };
            try {
                  const newMessage = new Message(msg);
                  await newMessage.save();
                  io.to(socket.room).emit("message", msg);
            } catch (err) {
                  console.log("Error saving message:", err);
            }
      });

      socket.on("typing", () => {
            socket.to(socket.room).emit("typing", socket.username);
      });

      socket.on("stop-typing", () => {
            socket.to(socket.room).emit("stop-typing");
      });

      socket.on("delete-history", async () => {
            try {
                  await Message.deleteMany({ room: socket.room });
                  io.to(socket.room).emit("history-deleted");
            } catch (err) {
                  console.log("Error deleting history:", err);
            }
      });

      socket.on("disconnect", () => {
            if (socket.username && socket.room) {
                  socket.to(socket.room).emit("message", {
                        user: "System",
                        text: `${socket.username} left the chat.`,
                  });

                  if (socket.roomType === "personal") {
                        personalRooms[socket.room] = (personalRooms[socket.room] || []).filter(id => id !== socket.id);
                  }
            }
      });
});

server.listen(PORT, () => console.log(`Server running on PORT: ${PORT}`));
