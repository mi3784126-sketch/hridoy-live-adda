const express = require("express");
const admin = require("firebase-admin");
const {
  AccessToken,
  RoomServiceClient
} = require("livekit-server-sdk");

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const ROOM_NAME = "hridoy_main_room";

const requiredEnv = [
  "LIVEKIT_URL",
  "LIVEKIT_API_KEY",
  "LIVEKIT_API_SECRET",
  "FIREBASE_SERVICE_ACCOUNT"
];

for (const key of requiredEnv) {
  if (!process.env[key]) {
    throw new Error("Missing environment variable: " + key);
  }
}

admin.initializeApp({
  credential: admin.credential.cert(
    JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
  )
});

const db = admin.firestore();

const livekit = new RoomServiceClient(
  process.env.LIVEKIT_URL,
  process.env.LIVEKIT_API_KEY,
  process.env.LIVEKIT_API_SECRET
);

// Firebase login verification
async function verifyUser(req, res, next) {
  try {
    const header = req.headers.authorization || "";

    if (!header.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Login required" });
    }

    const token = header.substring(7);
    req.user = await admin.auth().verifyIdToken(token);

    next();
  } catch (error) {
    return res.status(401).json({ error: "Invalid login token" });
  }
}

// Admin verification
async function verifyAdmin(req, res, next) {
  if (req.user.admin !== true) {
    return res.status(403).json({ error: "Admin access denied" });
  }

  next();
}

// Server status
app.get("/", (req, res) => {
  res.json({
    status: "online",
    app: "Hridoy Live Adda"
  });
});

// Create LiveKit token
app.post("/livekit/token", verifyUser, async (req, res) => {
  try {
    const userDoc = await db.collection("users")
      .doc(req.user.uid).get();

    const userName =
      userDoc.exists && userDoc.data().name
        ? String(userDoc.data().name).slice(0, 50)
        : "Member";

    const token = new AccessToken(
      process.env.LIVEKIT_API_KEY,
      process.env.LIVEKIT_API_SECRET,
      {
        identity: req.user.uid,
        name: userName,
        ttl: "1h"
      }
    );

    token.addGrant({
      roomJoin: true,
      room: ROOM_NAME,
      canPublish: true,
      canSubscribe: true
    });

    const jwt = await token.toJwt();

    res.json({
      serverUrl: process.env.LIVEKIT_URL,
      participantToken: jwt,
      roomName: ROOM_NAME
    });

  } catch (error) {
    res.status(500).json({ error: "Token creation failed" });
  }
});

// List room participants
app.get(
  "/admin/participants",
  verifyUser,
  verifyAdmin,
  async (req, res) => {
    try {
      const participants =
        await livekit.listParticipants(ROOM_NAME);

      res.json({ participants });
    } catch (error) {
      res.status(500).json({ error: "Could not list participants" });
    }
  }
);

// Remove participant
app.post(
  "/admin/kick",
  verifyUser,
  verifyAdmin,
  async (req, res) => {
    try {
      const identity = req.body.identity;

      if (!identity || identity === req.user.uid) {
        return res.status(400).json({ error: "Invalid participant" });
      }

      await livekit.removeParticipant(
        ROOM_NAME,
        identity
      );

      res.json({ success: true });

    } catch (error) {
      res.status(500).json({ error: "Could not remove participant" });
    }
  }
);

// Mute participant microphone
app.post(
  "/admin/mute",
  verifyUser,
  verifyAdmin,
  async (req, res) => {
    try {
      const { identity, trackSid } = req.body;

      if (!identity || !trackSid || identity === req.user.uid) {
        return res.status(400).json({ error: "Invalid request" });
      }

      await livekit.mutePublishedTrack(
        ROOM_NAME,
        identity,
        trackSid,
        true
      );

      res.json({ success: true });

    } catch (error) {
      res.status(500).json({ error: "Could not mute participant" });
    }
  }
);

app.listen(PORT, "0.0.0.0", () => {
  console.log("Hridoy Live Adda server running on port " + PORT);
});
