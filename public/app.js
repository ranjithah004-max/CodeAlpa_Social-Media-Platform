const state = {
  token: localStorage.getItem("loopToken"),
  user: JSON.parse(localStorage.getItem("loopUser") || "null"),
  register: false,
  commentPostId: null,
};
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) =>
  String(value).replace(
    /[&<>'"]/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[
        char
      ],
  );
function headers() {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${state.token}`,
  };
}
function toast(message) {
  $("#toast").textContent = message;
  $("#toast").classList.add("show");
  setTimeout(() => $("#toast").classList.remove("show"), 2400);
}
function initials(name) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}
function time(value) {
  const seconds = Math.max(
    1,
    Math.floor((Date.now() - new Date(value + "Z")) / 1000),
  );
  return seconds < 60
    ? "just now"
    : seconds < 3600
      ? `${Math.floor(seconds / 60)}m`
      : seconds < 86400
        ? `${Math.floor(seconds / 3600)}h`
        : `${Math.floor(seconds / 86400)}d`;
}
function show(view) {
  $("#welcome").hidden = view !== "welcome";
  $("#feedView").hidden = view !== "feed";
  $("#profileView").hidden = view !== "profile";
}
function saveAuth(data) {
  state.token = data.token;
  state.user = data.user;
  localStorage.setItem("loopToken", data.token);
  localStorage.setItem("loopUser", JSON.stringify(data.user));
}
function renderHeader() {
  $("#headerActions").innerHTML = state.user
    ? `<button class="link-btn" id="headerProfile">@${escapeHtml(state.user.username)}</button>`
    : "";
  $("#headerProfile")?.addEventListener("click", () =>
    loadProfile(state.user.username),
  );
}
function userMarkup(user) {
  return `<div class="user-line"><span class="avatar">${initials(user.name)}</span><div><strong>${escapeHtml(user.name)}</strong><p>@${escapeHtml(user.username)}</p></div></div>`;
}
function postMarkup(post) {
  return `<article class="post"><div class="post-top">${userMarkup(post)}<button class="link-btn" onclick="profile('${escapeHtml(post.username)}')">View</button></div><p class="post-content">${escapeHtml(post.content)}</p><small>${time(post.created_at)}</small><div class="post-actions"><button class="${post.liked ? "active" : ""}" onclick="likePost(${post.id})">♥ ${post.like_count}</button><button onclick="openComments(${post.id})">◌ ${post.comment_count} Comments</button></div></article>`;
}
async function loadFeed() {
  const response = await fetch("/api/feed", { headers: headers() });
  if (!response.ok) return signOut();
  const posts = await response.json();
  $("#posts").innerHTML = posts.length
    ? posts.map(postMarkup).join("")
    : "<p>There are no posts yet. Be the first to share something.</p>";
  $("#me").innerHTML = userMarkup(state.user);
  renderHeader();
  show("feed");
}
window.likePost = async (id) => {
  const response = await fetch(`/api/posts/${id}/like`, {
    method: "POST",
    headers: headers(),
  });
  if (!response.ok) return toast("Please sign in again.");
  loadFeed();
};
window.openComments = async (id) => {
  state.commentPostId = id;
  const comments = await fetch(`/api/posts/${id}/comments`, {
    headers: headers(),
  }).then((response) => response.json());
  $("#comments").innerHTML = comments.length
    ? comments
        .map(
          (comment) =>
            `<div class="comment"><strong>@${escapeHtml(comment.username)}</strong><p>${escapeHtml(comment.content)}</p></div>`,
        )
        .join("")
    : "<p>No comments yet.</p>";
  $("#commentDialog").showModal();
};
window.profile = (username) => loadProfile(username);
async function loadProfile(username) {
  const response = await fetch(`/api/users/${username}`, {
    headers: headers(),
  });
  const data = await response.json();
  if (!response.ok) return toast(data.message);
  const own = data.id === state.user.id;
  $("#profileView").innerHTML =
    `<div class="profile"><button class="link-btn" onclick="backToFeed()">← Back to feed</button><section class="profile-card">${userMarkup(data)}<p>${escapeHtml(data.bio || "No bio yet.")}</p><div class="stats"><span><strong>${data.followers}</strong> followers</span><span><strong>${data.following}</strong> following</span><span><strong>${data.posts.length}</strong> posts</span></div>${own ? `<button class="secondary" onclick="editBio('${escapeHtml(data.bio)}')">Edit bio</button>` : `<button class="primary" onclick="followUser(${data.id})">${data.is_following ? "Unfollow" : "Follow"}</button>`}</section><h2>Posts</h2><div>${data.posts.map(postMarkup).join("") || "<p>No posts yet.</p>"}</div></div>`;
  show("profile");
}
window.backToFeed = loadFeed;
window.followUser = async (id) => {
  const response = await fetch(`/api/users/${id}/follow`, {
    method: "POST",
    headers: headers(),
  });
  if (!response.ok) return toast("Could not update follow status.");
  const username = $("#profileView strong + p")?.textContent?.slice(1);
  if (username) loadProfile(username);
};
window.editBio = async (current) => {
  const bio = prompt("Write a short bio (maximum 160 characters):", current);
  if (bio === null) return;
  const response = await fetch("/api/profile", {
    method: "PUT",
    headers: headers(),
    body: JSON.stringify({ bio }),
  });
  const data = await response.json();
  if (!response.ok) return toast(data.message);
  loadProfile(state.user.username);
};
function openAuth(register) {
  state.register = register;
  $("#authTitle").textContent = register
    ? "Create your account"
    : "Welcome back";
  ["#fullName", "#username", "#email"].forEach((selector) => {
    $(selector).style.display = register ? "block" : "none";
    $(selector).required = register;
  });
  $("#login").style.display = register ? "none" : "block";
  $("#login").required = !register;
  $("#switchAuth").textContent = register
    ? "Already have an account? Sign in"
    : "New to Loop? Create an account";
  $("#authDialog").showModal();
}
function signOut() {
  localStorage.removeItem("loopToken");
  localStorage.removeItem("loopUser");
  state.token = null;
  state.user = null;
  renderHeader();
  show("welcome");
}
$("#registerBtn").onclick = () => openAuth(true);
$("#loginBtn").onclick = () => openAuth(false);
$("#switchAuth").onclick = () => openAuth(!state.register);
$("#myProfile").onclick = () => loadProfile(state.user.username);
$("#signOut").onclick = signOut;
$(".close").onclick = () => $("#authDialog").close();
document.querySelectorAll(".close")[1].onclick = () =>
  $("#commentDialog").close();
$("#authForm").onsubmit = async (event) => {
  event.preventDefault();
  const endpoint = state.register ? "/api/register" : "/api/login";
  const body = state.register
    ? {
        name: $("#fullName").value,
        username: $("#username").value,
        email: $("#email").value,
        password: $("#password").value,
      }
    : { login: $("#login").value, password: $("#password").value };
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) return toast(data.message);
  saveAuth(data);
  $("#authDialog").close();
  loadFeed();
};
$("#postContent").oninput = () =>
  ($("#counter").textContent = `${$("#postContent").value.length} / 500`);
$("#postForm").onsubmit = async (event) => {
  event.preventDefault();
  const response = await fetch("/api/posts", {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ content: $("#postContent").value }),
  });
  const data = await response.json();
  if (!response.ok) return toast(data.message);
  $("#postContent").value = "";
  $("#counter").textContent = "0 / 500";
  toast("Post published!");
  loadFeed();
};
$("#commentForm").onsubmit = async (event) => {
  event.preventDefault();
  const response = await fetch(`/api/posts/${state.commentPostId}/comments`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ content: $("#commentContent").value }),
  });
  const data = await response.json();
  if (!response.ok) return toast(data.message);
  $("#commentContent").value = "";
  openComments(state.commentPostId);
};
if (state.user && state.token) loadFeed();
else show("welcome");
