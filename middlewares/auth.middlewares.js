const { expressjwt: jwt } = require("express-jwt")

const isAuthenticated = jwt({
  secret: process.env.TOKEN_SECRET,
  algorithms: ["HS256"],
  requestProperty: "payload",
  getToken: (req) => { // esto es donde va a venir la info TOKEN
    if(req.headers === undefined || req.headers.authorization === undefined){
      return null
    }

    const tokenArr = req.headers.authorization.split(" ")
    const tokenType = tokenArr[0]
    const token = tokenArr[1]
    if(tokenType !== "Bearer"){
      return null;
    }
    return token
  }
})

const isAdmin = (req, res, next) => {
  if(req.payload.role !== "admin"){
    res.status(403).json({errorMessage: "No eres Admin"})
    return;
  } else {
    next()
  }
}
module.exports = {
  isAuthenticated,
  isAdmin    
} 
