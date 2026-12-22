const express = require("express");
const { authenticateUser } = require("../middleware/auth");
const { cacheGet } = require("../middleware/cache");
const { listGoods } = require("../controllers/goodsController");

const router = express.Router();
router.get("/", authenticateUser, cacheGet(300), listGoods);

module.exports = router;
