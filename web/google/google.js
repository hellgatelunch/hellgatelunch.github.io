// The site's calendar feed, wherever the site is served from.
(function () {
  var base = location.host + location.pathname.replace(/google\/?(index\.html)?$/, "");
  // ?school=pine-ridge: that school's calendar. Without it, Hellgate's.
  var id = (location.search.match(/[?&]school=([a-z0-9-]{1,40})(?:&|$)/) || [])[1];
  if (id === "hellgate") id = "";
  var feed = base + (id ? "data/schools/" + id + "/calendar.ics" : "calendar.ics");
  var url = "https://calendar.google.com/calendar/render?cid=" + encodeURIComponent("webcal://" + feed);
  document.getElementById("add").href = url;
  // The words for another school: its logo and the name its calendar has in Google.
  if (id) {
    Array.prototype.forEach.call(document.querySelectorAll(".first"), function (e) { e.hidden = true; });
    fetch("../data/schools.json").then(function (r) { return r.json(); }).then(function (o) {
      var x = o.schools.filter(function (s) { return s.id === id; })[0];
      if (!x || !/^data\/schools\/[a-z0-9-]+\/[a-z0-9-]+\.png$/.test(x.logo) || !/^#[0-9A-F]{6}$/.test(x.colors.main)) return;
      Array.prototype.forEach.call(document.querySelectorAll(".cal"), function (e) { e.textContent = x.name + " Lunch"; });
      var img = document.querySelector(".band img");
      img.src = "../" + x.logo; img.alt = x.name;
      document.documentElement.style.setProperty("--green", x.colors.main);
      document.documentElement.style.setProperty("--gold", x.colors.high);
    }).catch(function () {});
  }
  // Google only adds calendars on a computer: on a phone, say so instead of opening a page that can't do it.
  if (/android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent)) {
    document.getElementById("body").hidden = true;
    document.getElementById("phone").hidden = false;
    document.getElementById("here").textContent = location.host + location.pathname.replace(/index\.html$/, "") + (id ? "?school=" + id : "");
    document.getElementById("feed").textContent = location.protocol + "//" + feed;
  } else {
    location.href = url;
  }
})();
