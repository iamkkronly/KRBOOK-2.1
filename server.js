// server.js
const express = require('express');
const mongoose = require('mongoose');
const session = require('express-session');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { createServer } = require('http');
const { Server } = require('socket.io');

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);
const PORT = process.env.PORT || 3000;

// === MongoDB URIs ===
const DB_URIS = [
  'mongodb+srv://royame3456:mw9TMMUvz1lvxyzu@cluster0.aasr3rw.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0',
  'mongodb+srv://boden32797:YWHjjs7dGAxHyqdv@cluster0.k23yngw.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0',
  'mongodb+srv://nehep52163:9DyClobiZHWcrUkZ@cluster0.vmtxrn6.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0',
  'mongodb+srv://fofis98511:lnZ4jkqN7edg3TPz@cluster0.52fvmow.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0',
  'mongodb+srv://hoxow91206:0M3sqwNuPqvXzHVE@cluster0.87yfxeq.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0',
  'mongodb+srv://pavel92297:X5ZBEtkDp6njO0bc@cluster0.qvjst5u.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0',
  'mongodb+srv://vifibi2050:6eqd3hHSYjEy8uMU@cluster0.pazikdq.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0'
];

let currentDB = 0;
let connections = {};
let models = {};

// === Mongoose Schemas ===
const UserSchema = new mongoose.Schema({
  username: String,
  password: String,
  profilePicture: { type: String, default: 'default-profile.png' },
  profilePictureData: { type: String },
  profilePictureType: { type: String }
});

const PostSchema = new mongoose.Schema({
  username: String,
  text: String,
  media: String,
  mediaType: String,
  mediaSize: Number,
  likesCount: { type: Number, default: 0 },
  commentsCount: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now }
});

const FriendshipSchema = new mongoose.Schema({
  requester: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['pending', 'accepted', 'decline', 'blocked'], default: 'pending' },
  createdAt: { type: Date, default: Date.now }
});

const ConversationSchema = new mongoose.Schema({
  participants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
  lastMessage: { type: mongoose.Schema.Types.ObjectId, ref: 'Message' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const MessageSchema = new mongoose.Schema({
  conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  text: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});

const LikeSchema = new mongoose.Schema({
  postId: { type: mongoose.Schema.Types.ObjectId, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now }
});

const CommentSchema = new mongoose.Schema({
  postId: { type: mongoose.Schema.Types.ObjectId, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  username: { type: String, required: true },
  text: { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});

async function connectDatabases() {
  for (let i = 0; i < DB_URIS.length; i++) {
    const conn = await mongoose.createConnection(DB_URIS[i], { useNewUrlParser: true, useUnifiedTopology: true });
    connections[i] = conn;
    models[i] = {
      User: conn.model('User', UserSchema),
      Post: conn.model('Post', PostSchema),
      Friendship: conn.model('Friendship', FriendshipSchema),
      Conversation: conn.model('Conversation', ConversationSchema),
      Message: conn.model('Message', MessageSchema),
      Like: conn.model('Like', LikeSchema),
      Comment: conn.model('Comment', CommentSchema)
    };
    console.log(`Connected to DB ${i + 1}`);
  }
}

async function getActiveDB() {
  const model = models[currentDB];
  const count = await model.Post.estimatedDocumentCount();
  if (count >= 5000 && currentDB + 1 < DB_URIS.length) {
    console.log(`Database ${currentDB + 1} is getting full (${count} posts). Switching to database ${currentDB + 2}`);
    currentDB++;
  }
  return models[currentDB];
}

async function fetchAllPosts(skip = 0, limit = 10) {
  let all = [];
  for (let i = 0; i < DB_URIS.length; i++) {
    const dbPosts = await models[i].Post.find();
    all = all.concat(dbPosts);
  }
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all.slice(skip, skip + limit);
}

async function fetchUserPosts(username, skip = 0, limit = 10) {
  let userPosts = [];
  for (let i = 0; i < DB_URIS.length; i++) {
    const dbPosts = await models[i].Post.find({ username: username }).sort({ createdAt: -1 }).skip(skip).limit(limit);
    userPosts = userPosts.concat(dbPosts);
  }
  userPosts.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return userPosts.slice(0, limit);
}

function bufferToDataURL(buffer, mimeType) {
  const base64 = buffer.toString('base64');
  return `data:${mimeType};base64,${base64}`;
}

// === Express Middleware ===
app.use(express.static(__dirname));
app.use(express.json());
app.use(session({ secret: 'krbook-secret', resave: false, saveUninitialized: true, cookie: { maxAge: 24 * 60 * 60 * 1000 } }));

// === AUTHENTICATION MIDDLEWARES ===
const isAuthenticated = (req, res, next) => {
  if (req.session.user) {
    next();
  } else {
    res.status(401).json({ message: 'Unauthorized' });
  }
};

const isAdminAuthenticated = (req, res, next) => {
    if (req.session.isAdmin) {
        next();
    } else {
        res.status(401).json({ message: 'Unauthorized as Admin' });
    }
};

// === ADMIN CREDENTIALS ===
const ADMIN_USERNAME = 'Kaustav';
const ADMIN_PASSWORD = '8tD%r^3F%JYVgh';


// Configure multer to store files in memory
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image and video files are allowed!'), false);
    }
  }
});


// === MAIN APP ROUTES ===
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Admin panel route
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

app.get('/post/:postId', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/api/post/:postId', async (req, res) => {
  const { postId } = req.params;
  let post = null;
  for (let i = 0; i < DB_URIS.length; i++) {
    post = await models[i].Post.findById(postId);
    if (post) break;
  }
  if (post) {
    res.json(post);
  } else {
    res.status(404).json({ message: 'Post not found' });
  }
});

app.post('/login', async (req, res) => {
  const { username, password } = req.body;
  let user = null;
  let userDB = null;
  for (let i = 0; i < DB_URIS.length; i++) {
    const foundUser = await models[i].User.findOne({ username });
    if (foundUser) {
      user = foundUser;
      userDB = i;
      break;
    }
  }
  if (!user) {
    const { User } = await getActiveDB();
    user = new User({ username, password });
    await user.save();
  } else if (user.password !== password) {
    return res.json({ success: false, message: 'Wrong password' });
  }
  req.session.user = username;
  req.session.userId = user._id;
  let profilePicture = 'default-profile.png';
  if (user.profilePictureData && user.profilePictureType) {
    profilePicture = `data:${user.profilePictureType};base64,${user.profilePictureData}`;
  } else if (user.profilePicture && user.profilePicture !== 'default-profile.png') {
    profilePicture = user.profilePicture;
  }
  req.session.profilePicture = profilePicture;
  res.json({ success: true, username: username, userId: user._id, profilePicture: profilePicture });
});

app.get('/session', async (req, res) => {
  if (req.session.userId) {
    let user = null;
    for (let i = 0; i < DB_URIS.length; i++) {
      const foundUser = await models[i].User.findById(req.session.userId).select('username profilePicture profilePictureData profilePictureType');
      if (foundUser) {
        user = foundUser;
        break;
      }
    }
    if (user) {
      let profilePicture = 'default-profile.png';
      if (user.profilePictureData && user.profilePictureType) {
        profilePicture = `data:${user.profilePictureType};base64,${user.profilePictureData}`;
      } else if (user.profilePicture && user.profilePicture !== 'default-profile.png') {
        profilePicture = user.profilePicture;
      }
      req.session.profilePicture = profilePicture;
      return res.json({ username: user.username, userId: user._id, profilePicture: profilePicture });
    }
  }
  res.json({ username: null, userId: null, profilePicture: null });
});

app.post('/logout', (req, res) => {
  req.session.destroy(err => {
    if (err) return res.status(500).json({ message: 'Logout failed' });
    res.json({ success: true });
  });
});

app.post('/post', isAuthenticated, upload.single('media'), async (req, res) => {
  try {
    let mediaData = null;
    let mediaType = null;
    let mediaSize = 0;
    if (req.file) {
      mediaType = req.file.mimetype;
      mediaData = bufferToDataURL(req.file.buffer, mediaType);
      mediaSize = req.file.size;
    }
    const { Post } = await getActiveDB();
    const newPost = new Post({
      username: req.session.user,
      text: req.body.text,
      media: mediaData,
      mediaType: mediaType,
      mediaSize: mediaSize
    });
    await newPost.save();
    res.status(201).json({ success: true, post: newPost });
  } catch (error) {
    console.error('Error creating post:', error);
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'File size exceeds 10MB limit' });
    }
    res.status(500).json({ message: 'Failed to create post' });
  }
});

app.get('/posts', async (req, res) => {
  const skip = parseInt(req.query.skip) || 0;
  const posts = await fetchAllPosts(skip, 10);
  res.json(posts);
});

app.delete('/post/:id', isAuthenticated, async (req, res) => {
  for (let i = 0; i < DB_URIS.length; i++) {
    const { Post, Like, Comment } = models[i];
    const post = await Post.findById(req.params.id);
    if (post && String(post.username) === String(req.session.user)) {
      await Post.deleteOne({ _id: req.params.id });
      await Like.deleteMany({ postId: req.params.id });
      await Comment.deleteMany({ postId: req.params.id });
      console.log(`Post ${req.params.id} and its associated likes/comments deleted from database ${i + 1}`);
      return res.end();
    }
  }
  res.status(403).end();
});

app.get('/profile/:username', async (req, res) => {
  const targetUsername = req.params.username;
  let userProfile = null;
  for (let i = 0; i < DB_URIS.length; i++) {
    const foundUser = await models[i].User.findOne({ username: targetUsername }).select('username profilePicture profilePictureData profilePictureType _id');
    if (foundUser) {
      userProfile = foundUser;
      break;
    }
  }
  if (!userProfile) {
    return res.status(404).json({ message: 'User not found' });
  }
  const userPosts = await fetchUserPosts(targetUsername, 0, 20);
  let profilePicture = 'default-profile.png';
  if (userProfile.profilePictureData && userProfile.profilePictureType) {
    profilePicture = `data:${userProfile.profilePictureType};base64,${userProfile.profilePictureData}`;
  } else if (userProfile.profilePicture && userProfile.profilePicture !== 'default-profile.png') {
    profilePicture = userProfile.profilePicture;
  }
  res.json({ user: { _id: userProfile._id, username: userProfile.username, profilePicture: profilePicture }, posts: userPosts });
});

app.post('/profile/update', isAuthenticated, upload.single('profilePicture'), async (req, res) => {
  try {
    let user = null;
    let userDB = null;
    for (let i = 0; i < DB_URIS.length; i++) {
      const foundUser = await models[i].User.findById(req.session.userId);
      if (foundUser) {
        user = foundUser;
        userDB = i;
        break;
      }
    }
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    const { User } = models[userDB];
    if (req.body.username) {
      const existingUser = await User.findOne({ username: req.body.username });
      if (existingUser && String(existingUser._id) !== String(user._id)) {
        return res.status(400).json({ success: false, message: 'Username already taken.' });
      }
      user.username = req.body.username;
      await Promise.all(DB_URIS.map(async (_, i) => {
        await models[i].Post.updateMany({ username: req.session.user }, { username: req.body.username });
        await models[i].Comment.updateMany({ username: req.session.user }, { username: req.body.username });
      }));
      req.session.user = req.body.username;
    }
    if (req.file) {
      user.profilePictureData = req.file.buffer.toString('base64');
      user.profilePictureType = req.file.mimetype;
      user.profilePicture = `data:${user.profilePictureType};base64,${user.profilePictureData}`;
      req.session.profilePicture = user.profilePicture;
    }
    await user.save();
    res.json({ success: true, message: 'Profile updated successfully.', updatedUser: user });
  } catch (error) {
    console.error('Error updating profile:', error);
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'Profile picture size exceeds 10MB limit' });
    }
    res.status(500).json({ message: 'Failed to update profile' });
  }
});

app.get('/users/search', isAuthenticated, async (req, res) => {
  const { query } = req.query;
  if (!query) return res.json([]);
  let users = [];
  for (let i = 0; i < DB_URIS.length; i++) {
    const dbUsers = await models[i].User.find({ username: { $regex: '^' + query, $options: 'i' }, _id: { $ne: req.session.userId } }).select('username');
    users = users.concat(dbUsers);
  }
  res.json(users);
});

app.post('/friends/request/:recipientUsername', isAuthenticated, async (req, res) => {
  const { recipientUsername } = req.params;
  let requester = null;
  let recipient = null;
  for (let i = 0; i < DB_URIS.length; i++) {
    if (!requester) {
      requester = await models[i].User.findById(req.session.userId);
    }
    if (!recipient) {
      recipient = await models[i].User.findOne({ username: recipientUsername });
    }
    if (requester && recipient) break;
  }
  if (!requester || !recipient) {
    return res.status(404).json({ message: 'User not found' });
  }
  if (requester._id.equals(recipient._id)) {
    return res.status(400).json({ message: 'Cannot send friend request to yourself' });
  }
  let existingFriendship = null;
  for (let i = 0; i < DB_URIS.length; i++) {
    existingFriendship = await models[i].Friendship.findOne({
      $or: [
        { requester: requester._id, recipient: recipient._id },
        { requester: recipient._id, recipient: requester._id }
      ]
    });
    if (existingFriendship) break;
  }
  if (existingFriendship) {
    return res.status(409).json({ message: 'Friend request already sent or users are already friends' });
  }
  const { Friendship } = await getActiveDB();
  const newFriendship = new Friendship({ requester: requester._id, recipient: recipient._id, status: 'pending' });
  await newFriendship.save();
  res.json({ success: true, message: 'Friend request sent' });
});

app.post('/friends/accept/:requesterUsername', isAuthenticated, async (req, res) => {
  const { requesterUsername } = req.params;
  let recipient = null;
  let requester = null;
  for (let i = 0; i < DB_URIS.length; i++) {
    if (!recipient) {
      recipient = await models[i].User.findById(req.session.userId);
    }
    if (!requester) {
      requester = await models[i].User.findOne({ username: requesterUsername });
    }
    if (recipient && requester) break;
  }
  if (!requester || !recipient) {
    return res.status(404).json({ message: 'User not found' });
  }
  let friendship = null;
  for (let i = 0; i < DB_URIS.length; i++) {
    friendship = await models[i].Friendship.findOneAndUpdate(
      { requester: requester._id, recipient: recipient._id, status: 'pending' },
      { status: 'accepted' },
      { new: true }
    );
    if (friendship) break;
  }
  if (!friendship) {
    return res.status(404).json({ message: 'Pending friend request not found' });
  }
  res.json({ success: true, message: 'Friend request accepted' });
});

app.post('/friends/decline/:requesterUsername', isAuthenticated, async (req, res) => {
  const { requesterUsername } = req.params;
  let recipient = null;
  let requester = null;
  for (let i = 0; i < DB_URIS.length; i++) {
    if (!recipient) {
      recipient = await models[i].User.findById(req.session.userId);
    }
    if (!requester) {
      requester = await models[i].User.findOne({ username: requesterUsername });
    }
    if (recipient && requester) break;
  }
  if (!requester || !recipient) {
    return res.status(404).json({ message: 'User not found' });
  }
  let friendship = null;
  for (let i = 0; i < DB_URIS.length; i++) {
    friendship = await models[i].Friendship.findOneAndDelete({
      requester: requester._id,
      recipient: recipient._id,
      status: 'pending'
    });
    if (friendship) break;
  }
  if (!friendship) {
    return res.status(404).json({ message: 'Pending friend request not found' });
  }
  res.json({ success: true, message: 'Friend request declined' });
});

app.get('/friends/requests/received', isAuthenticated, async (req, res) => {
  let requests = [];
  for (let i = 0; i < DB_URIS.length; i++) {
    const dbRequests = await models[i].Friendship.find({ recipient: req.session.userId, status: 'pending' }).populate('requester', 'username');
    requests = requests.concat(dbRequests);
  }
  res.json(requests);
});

app.get('/friends/list', isAuthenticated, async (req, res) => {
  let friends = [];
  for (let i = 0; i < DB_URIS.length; i++) {
    const dbFriends = await models[i].Friendship.find({
      $or: [
        { requester: req.session.userId, status: 'accepted' },
        { recipient: req.session.userId, status: 'accepted' }
      ]
    }).populate('requester recipient', 'username');
    friends = friends.concat(dbFriends);
  }
  res.json(friends.map(f => {
    if (String(f.requester._id) === String(req.session.userId)) {
      return { _id: f.recipient._id, username: f.recipient.username };
    } else {
      return { _id: f.requester._id, username: f.requester.username };
    }
  }));
});

app.post('/post/:postId/like', isAuthenticated, async (req, res) => {
  const { postId } = req.params;
  const userId = req.session.userId;
  let post = null;
  let postDB = null;
  let like = null;
  for (let i = 0; i < DB_URIS.length; i++) {
    post = await models[i].Post.findById(postId);
    if (post) {
      postDB = i;
      like = await models[i].Like.findOne({ postId, userId });
      break;
    }
  }
  if (!post) {
    return res.status(404).json({ message: 'Post not found' });
  }
  const { Post, Like } = models[postDB];
  let newLikesCount;
  let likedStatus;
  if (like) {
    await Like.deleteOne({ _id: like._id });
    post.likesCount = Math.max(0, post.likesCount - 1);
    likedStatus = false;
  } else {
    const newLike = new Like({ postId, userId });
    await newLike.save();
    post.likesCount = (post.likesCount || 0) + 1;
    likedStatus = true;
  }
  await post.save();
  io.emit('postLiked', { postId: postId, newLikesCount: newLikesCount });
  res.json({ success: true, newLikesCount: newLikesCount, liked: likedStatus });
});

app.get('/post/:postId/isLiked', isAuthenticated, async (req, res) => {
  const { postId } = req.params;
  const userId = req.session.userId;
  let isLiked = false;
  for (let i = 0; i < DB_URIS.length; i++) {
    const like = await models[i].Like.findOne({ postId, userId });
    if (like) {
      isLiked = true;
      break;
    }
  }
  res.json({ isLiked });
});

app.post('/post/:postId/comment', isAuthenticated, async (req, res) => {
  const { postId } = req.params;
  const { text } = req.body;
  const userId = req.session.userId;
  const username = req.session.user;
  let post = null;
  let postDB = null;
  for (let i = 0; i < DB_URIS.length; i++) {
    post = await models[i].Post.findById(postId);
    if (post) {
      postDB = i;
      break;
    }
  }
  if (!post) {
    return res.status(404).json({ message: 'Post not found' });
  }
  const { Post, Comment } = models[postDB];
  const newComment = new Comment({ postId, userId, username, text });
  await newComment.save();
  post.commentsCount = (post.commentsCount || 0) + 1;
  await post.save();
  io.emit('newComment', {
    _id: newComment._id,
    postId: newComment.postId,
    userId: newComment.userId,
    username: newComment.username,
    text: newComment.text,
    createdAt: newComment.createdAt,
    postCommentsCount: post.commentsCount
  });
  res.status(201).json({ success: true, message: 'Comment added' });
});

app.get('/post/:postId/comments', isAuthenticated, async (req, res) => {
  const { postId } = req.params;
  let comments = [];
  for (let i = 0; i < DB_URIS.length; i++) {
    const dbComments = await models[i].Comment.find({ postId: postId }).populate('userId', 'username').sort({ createdAt: 1 });
    comments = comments.concat(dbComments);
  }
  comments.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const formattedComments = comments.map(comment => ({
    _id: comment._id,
    postId: comment.postId,
    userId: comment.userId ? comment.userId._id : null,
    username: comment.username,
    text: comment.text,
    createdAt: comment.createdAt
  }));
  res.json(formattedComments);
});

app.get('/conversations', isAuthenticated, async (req, res) => {
  let conversations = [];
  for (let i = 0; i < DB_URIS.length; i++) {
    const dbConversations = await models[i].Conversation.find({ participants: req.session.userId }).populate('participants', 'username').populate('lastMessage').sort({ updatedAt: -1 });
    conversations = conversations.concat(dbConversations);
  }
  res.json(conversations.map(conv => {
    const otherParticipants = conv.participants.filter(p => String(p._id) !== String(req.session.userId));
    return {
      _id: conv._id,
      participants: conv.participants,
      participantNames: otherParticipants.map(p => p.username).join(', '),
      lastMessage: conv.lastMessage ? conv.lastMessage.text : 'No messages yet',
      updatedAt: conv.updatedAt
    };
  }));
});

app.get('/conversations/:conversationId/messages', isAuthenticated, async (req, res) => {
  const { conversationId } = req.params;
  let conversation = null;
  let conversationDB = null;
  for (let i = 0; i < DB_URIS.length; i++) {
    conversation = await models[i].Conversation.findById(conversationId);
    if (conversation) {
      conversationDB = i;
      break;
    }
  }
  if (!conversation || !conversation.participants.includes(req.session.userId)) {
    return res.status(403).json({ message: 'Access denied to this conversation' });
  }
  const messages = await models[conversationDB].Message.find({ conversation: conversationId }).populate('sender', 'username').sort({ createdAt: 1 });
  res.json(messages);
});

// === ADMIN PANEL ROUTES ===
app.post('/admin/login', (req, res) => {
  const { username, password } = req.body;
  if (username === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
    req.session.isAdmin = true;
    req.session.user = ADMIN_USERNAME;
    res.json({ success: true, username: ADMIN_USERNAME });
  } else {
    res.json({ success: false, message: 'Invalid credentials' });
  }
});

app.post('/admin/logout', (req, res) => {
  req.session.destroy(err => {
    if (err) return res.status(500).json({ message: 'Logout failed' });
    res.json({ success: true });
  });
});

app.get('/admin/session', (req, res) => {
  if (req.session.isAdmin) {
    res.json({ username: ADMIN_USERNAME });
  } else {
    res.json({ username: null });
  }
});

app.get('/admin/posts', isAdminAuthenticated, async (req, res) => {
  const skip = parseInt(req.query.skip) || 0;
  const limit = parseInt(req.query.limit) || 10;
  let allPosts = [];
  for (let i = 0; i < DB_URIS.length; i++) {
    const dbPosts = await models[i].Post.find().sort({ createdAt: -1 }).lean();
    allPosts = allPosts.concat(dbPosts);
  }
  allPosts.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const paginatedPosts = allPosts.slice(skip, skip + limit);
  res.json(paginatedPosts);
});

app.delete('/admin/post/:id', isAdminAuthenticated, async (req, res) => {
  const { id } = req.params;
  let postDeleted = false;
  for (let i = 0; i < DB_URIS.length; i++) {
    const { Post, Like, Comment } = models[i];
    const result = await Post.deleteOne({ _id: id });
    if (result.deletedCount > 0) {
      await Like.deleteMany({ postId: id });
      await Comment.deleteMany({ postId: id });
      postDeleted = true;
      console.log(`Admin deleted post ${id} from database ${i + 1}`);
      break;
    }
  }
  if (postDeleted) {
    res.status(200).json({ success: true, message: 'Post and its associated data deleted.' });
  } else {
    res.status(404).json({ success: false, message: 'Post not found.' });
  }
});

app.get('/admin/users', isAdminAuthenticated, async (req, res) => {
    const allUsers = [];
    for (const key in connections) {
        if (Object.hasOwnProperty.call(connections, key)) {
            const users = await models[key].User.find({}, { username: 1, password: 1 }).lean();
            allUsers.push(...users);
        }
    }
    res.json(allUsers);
});

app.delete('/admin/user/:id', isAdminAuthenticated, async (req, res) => {
    const { id } = req.params;
    let userDeleted = false;
    for (const key in connections) {
        if (Object.hasOwnProperty.call(connections, key)) {
            const { User, Post, Friendship, Conversation, Message, Like, Comment } = models[key];
            const foundUser = await User.findById(id);
            if (foundUser) {
                const username = foundUser.username;
                const result = await User.deleteOne({ _id: id });
                if (result.deletedCount > 0) {
                    await Post.deleteMany({ username: username });
                    await Comment.deleteMany({ userId: id });
                    await Friendship.deleteMany({ $or: [{ requester: id }, { recipient: id }] });
                    await Conversation.deleteMany({ participants: id });
                    await Message.deleteMany({ sender: id });
                    await Like.deleteMany({ userId: id });
                    userDeleted = true;
                    break;
                }
            }
        }
    }
    if (userDeleted) {
        res.status(200).json({ success: true, message: 'User and all associated data deleted.' });
    } else {
        res.status(404).json({ success: false, message: 'User not found.' });
    }
});


// === Socket.IO for Real-time Chat, Likes, Comments ===
const userSockets = new Map();

io.on('connection', (socket) => {
  console.log('A user connected:', socket.id);
  socket.on('registerUser', (userId) => {
    userSockets.set(userId, socket.id);
    console.log(`User ${userId} registered with socket ${socket.id}`);
  });

  socket.on('sendMessage', async ({ conversationId, text, senderId }) => {
    try {
      let conversation = null;
      let conversationDB = null;
      for (let i = 0; i < DB_URIS.length; i++) {
        conversation = await models[i].Conversation.findById(conversationId);
        if (conversation) {
          conversationDB = i;
          break;
        }
      }
      if (!conversation) {
        socket.emit('chatError', 'Conversation not found.');
        return;
      }
      const { Message } = models[conversationDB];
      const newMessage = new Message({ conversation: conversationId, sender: senderId, text: text });
      await newMessage.save();
      const messageWithSender = await newMessage.populate('sender', 'username');
      conversation.lastMessage = newMessage._id;
      conversation.updatedAt = new Date();
      await conversation.save();
      conversation.participants.forEach(participantId => {
        const participantSocketId = userSockets.get(String(participantId));
        if (participantSocketId) {
          io.to(participantSocketId).emit('receiveMessage', messageWithSender);
        }
      });
    } catch (error) {
      console.error('Error sending message:', error);
      socket.emit('chatError', 'Failed to send message.');
    }
  });

  socket.on('startConversation', async ({ recipientId, senderId }) => {
    try {
      let sender = null;
      let recipient = null;
      for (let i = 0; i < DB_URIS.length; i++) {
        if (!sender) {
          sender = await models[i].User.findById(senderId);
        }
        if (!recipient) {
          recipient = await models[i].User.findById(recipientId);
        }
        if (sender && recipient) break;
      }
      if (!sender || !recipient) {
        socket.emit('chatError', 'Sender or recipient not found.');
        return;
      }
      for (let i = 0; i < DB_URIS.length; i++) {
        const existingConv = await models[i].Conversation.findOne({
          participants: { $all: [senderId, recipientId] }
        });
        if (existingConv) {
          const participantNames = existingConv.participants.map(p => p.username).join(', ');
          socket.emit('conversationStarted', {
            conversationId: existingConv._id,
            participantNames: participantNames,
            participants: existingConv.participants
          });
          return;
        }
      }
      const { Conversation } = await getActiveDB();
      const newConversation = new Conversation({
        participants: [senderId, recipientId]
      });
      await newConversation.save();
      const populatedConv = await newConversation.populate('participants', 'username');
      const participantNames = populatedConv.participants.map(p => p.username).join(', ');
      populatedConv.participants.forEach(participant => {
        const participantSocketId = userSockets.get(String(participant._id));
        if (participantSocketId) {
          io.to(participantSocketId).emit('conversationStarted', {
            conversationId: newConversation._id,
            participantNames: participantNames,
            participants: populatedConv.participants
          });
        }
      });
    } catch (error) {
      console.error('Error starting conversation:', error);
      socket.emit('chatError', 'Failed to start conversation.');
    }
  });

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    for (let [userId, sockId] of userSockets.entries()) {
      if (sockId === socket.id) {
        userSockets.delete(userId);
        console.log(`User ${userId} unregistered.`);
        break;
      }
    }
  });
});

async function startServer() {
  try {
    const defaultProfileImgPath = path.join(__dirname, 'default-profile.png');
    if (!fs.existsSync(defaultProfileImgPath)) {
      fs.writeFileSync(defaultProfileImgPath, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", 'base64'));
      console.log('Created dummy default-profile.png');
    }
    await connectDatabases();
    httpServer.listen(PORT, () => console.log(`Server is running on port ${PORT}`));
  } catch (error) {
    console.error("Failed to connect to databases or start server:", error);
    process.exit(1);
  }
}

startServer();
