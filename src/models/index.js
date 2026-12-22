const { sequelize } = require("../config/database");

const User = require("./user")(sequelize);
const UserAddress = require("./userAddress")(sequelize);

const Transporter = require("./transporter")(sequelize);
const TransporterMember = require("./transporterMember")(sequelize);
const DriverProfile = require("./driverProfile")(sequelize);
const DriverPaymentAccount = require("./driverPaymentAccount")(sequelize);
const VehicleType = require("./vehicleType")(sequelize);
const Vehicle = require("./vehicle")(sequelize);
const VehicleDocument = require("./vehicleDocument")(sequelize);
const VehicleAvailability = require("./vehicleAvailability")(sequelize);
const VehicleMake = require("./vehicleMake")(sequelize);
const VehicleModelCatalog = require("./vehicleModelCatalog")(sequelize);
const VehicleModelSpec = require("./vehicleModelSpec")(sequelize);

const TransportRequest = require("./transportRequest")(sequelize);
const CargoItem = require("./cargoItem")(sequelize);
const CargoImage = require("./cargoImage")(sequelize);
const CargoEstimate = require("./cargoEstimate")(sequelize);
const Goods = require("./goods")(sequelize);
const ImageEstimate = require("./imageEstimate")(sequelize);
const WeightVerification = require("./weightVerification")(sequelize);
const Route = require("./route")(sequelize);

const FuelPrice = require("./fuelPrice")(sequelize);
const VehicleCostProfile = require("./vehicleCostProfile")(sequelize);
const PricingRule = require("./pricingRule")(sequelize);
const Quote = require("./quote")(sequelize);

const Booking = require("./booking")(sequelize);
const Payment = require("./payment")(sequelize);
const Payout = require("./payout")(sequelize);
const LedgerEntry = require("./ledgerEntry")(sequelize);
const Delivery = require("./delivery")(sequelize);
const DeliveryProof = require("./deliveryProof")(sequelize);
const TrackingEvent = require("./trackingEvent")(sequelize);
const Review = require("./review")(sequelize);
const Notification = require("./notification")(sequelize);
const AuditLog = require("./auditLog")(sequelize);
const JobOffer = require("./jobOffer")(sequelize);
const Invoice = require("./invoice")(sequelize);
const Dispute = require("./dispute")(sequelize);
const ChatConversation = require("./chatConversation")(sequelize);
const ChatMessage = require("./chatMessage")(sequelize);
const SupportTicket = require("./supportTicket")(sequelize);
const KnowledgeArticle = require("./knowledgeArticle")(sequelize);

const models = {
  sequelize,
  User,
  UserAddress,
  Transporter,
  TransporterMember,
  DriverProfile,
  DriverPaymentAccount,
  VehicleType,
  Vehicle,
  VehicleDocument,
  VehicleAvailability,
  VehicleMake,
  VehicleModelCatalog,
  VehicleModelSpec,
  TransportRequest,
  CargoItem,
  CargoImage,
  CargoEstimate,
  Goods,
  ImageEstimate,
  WeightVerification,
  Route,
  FuelPrice,
  VehicleCostProfile,
  PricingRule,
  Quote,
  Booking,
  Payment,
  Payout,
  LedgerEntry,
  Delivery,
  DeliveryProof,
  TrackingEvent,
  Review,
  Notification,
  AuditLog,
  JobOffer,
  Invoice,
  Dispute,
  ChatConversation,
  ChatMessage,
  SupportTicket,
  KnowledgeArticle,
};

const setupAssociations = () => {
  User.hasMany(UserAddress, { foreignKey: "user_id", as: "addresses" });
  UserAddress.belongsTo(User, { foreignKey: "user_id", as: "user" });
  User.hasOne(DriverProfile, { foreignKey: "user_id", as: "driver_profile" });
  DriverProfile.belongsTo(User, { foreignKey: "user_id", as: "user" });
  User.hasOne(DriverPaymentAccount, { foreignKey: "driver_user_id", as: "payment_account" });
  DriverPaymentAccount.belongsTo(User, { foreignKey: "driver_user_id", as: "driver" });

  User.hasMany(Transporter, { foreignKey: "owner_user_id", as: "owned_transporters" });
  Transporter.belongsTo(User, { foreignKey: "owner_user_id", as: "owner" });
  Transporter.hasMany(TransporterMember, { foreignKey: "transporter_id", as: "members" });
  TransporterMember.belongsTo(Transporter, { foreignKey: "transporter_id", as: "transporter" });
  User.hasMany(TransporterMember, { foreignKey: "user_id", as: "transporter_memberships" });
  TransporterMember.belongsTo(User, { foreignKey: "user_id", as: "user" });
  DriverProfile.belongsTo(Transporter, { foreignKey: "transporter_id", as: "transporter" });
  Transporter.hasMany(DriverProfile, { foreignKey: "transporter_id", as: "drivers" });

  VehicleType.hasMany(Vehicle, { foreignKey: "vehicle_type_id", as: "vehicles" });
  Vehicle.belongsTo(VehicleType, { foreignKey: "vehicle_type_id", as: "vehicle_type" });
  Transporter.hasMany(Vehicle, { foreignKey: "transporter_id", as: "vehicles" });
  Vehicle.belongsTo(Transporter, { foreignKey: "transporter_id", as: "transporter" });
  Vehicle.hasMany(VehicleDocument, { foreignKey: "vehicle_id", as: "documents" });
  VehicleDocument.belongsTo(Vehicle, { foreignKey: "vehicle_id", as: "vehicle" });
  Vehicle.hasMany(VehicleAvailability, { foreignKey: "vehicle_id", as: "availability_slots" });
  VehicleAvailability.belongsTo(Vehicle, { foreignKey: "vehicle_id", as: "vehicle" });
  Vehicle.hasOne(VehicleCostProfile, { foreignKey: "vehicle_id", as: "cost_profile" });
  VehicleCostProfile.belongsTo(Vehicle, { foreignKey: "vehicle_id", as: "vehicle" });

  // Catalog for driver autofill (make → model → year specs)
  VehicleMake.hasMany(VehicleModelCatalog, { foreignKey: "make_id", as: "models" });
  VehicleModelCatalog.belongsTo(VehicleMake, { foreignKey: "make_id", as: "make" });
  VehicleModelCatalog.hasMany(VehicleModelSpec, { foreignKey: "model_id", as: "specs" });
  VehicleModelSpec.belongsTo(VehicleModelCatalog, { foreignKey: "model_id", as: "model" });

  User.hasMany(TransportRequest, { foreignKey: "customer_id", as: "transport_requests" });
  TransportRequest.belongsTo(User, { foreignKey: "customer_id", as: "customer" });
  TransportRequest.hasMany(CargoItem, { foreignKey: "transport_request_id", as: "cargo_items" });
  CargoItem.belongsTo(TransportRequest, { foreignKey: "transport_request_id", as: "transport_request" });
  CargoItem.hasMany(CargoImage, { foreignKey: "cargo_item_id", as: "images" });
  CargoImage.belongsTo(CargoItem, { foreignKey: "cargo_item_id", as: "cargo_item" });
  CargoItem.hasMany(CargoEstimate, { foreignKey: "cargo_item_id", as: "estimates" });
  CargoEstimate.belongsTo(CargoItem, { foreignKey: "cargo_item_id", as: "cargo_item" });

  User.hasMany(ImageEstimate, { foreignKey: "user_id", as: "image_estimates" });
  ImageEstimate.belongsTo(User, { foreignKey: "user_id", as: "user" });
  Goods.hasMany(ImageEstimate, { foreignKey: "goods_id", as: "image_estimates" });
  ImageEstimate.belongsTo(Goods, { foreignKey: "goods_id", as: "goods" });
  CargoItem.hasMany(ImageEstimate, { foreignKey: "cargo_item_id", as: "image_estimates" });
  ImageEstimate.belongsTo(CargoItem, { foreignKey: "cargo_item_id", as: "cargo_item" });
  ImageEstimate.hasMany(WeightVerification, { foreignKey: "image_estimate_id", as: "verifications" });
  WeightVerification.belongsTo(ImageEstimate, { foreignKey: "image_estimate_id", as: "image_estimate" });
  User.hasMany(WeightVerification, { foreignKey: "verified_by", as: "weight_verifications" });
  WeightVerification.belongsTo(User, { foreignKey: "verified_by", as: "verifier" });

  TransportRequest.hasMany(Route, { foreignKey: "transport_request_id", as: "routes" });
  Route.belongsTo(TransportRequest, { foreignKey: "transport_request_id", as: "transport_request" });

  VehicleType.hasMany(PricingRule, { foreignKey: "vehicle_type_id", as: "pricing_rules" });
  PricingRule.belongsTo(VehicleType, { foreignKey: "vehicle_type_id", as: "vehicle_type" });
  TransportRequest.hasMany(Quote, { foreignKey: "transport_request_id", as: "quotes" });
  Quote.belongsTo(TransportRequest, { foreignKey: "transport_request_id", as: "transport_request" });
  Transporter.hasMany(Quote, { foreignKey: "transporter_id", as: "quotes" });
  Quote.belongsTo(Transporter, { foreignKey: "transporter_id", as: "transporter" });
  Vehicle.hasMany(Quote, { foreignKey: "vehicle_id", as: "quotes" });
  Quote.belongsTo(Vehicle, { foreignKey: "vehicle_id", as: "vehicle" });
  Route.hasMany(Quote, { foreignKey: "route_id", as: "quotes" });
  Quote.belongsTo(Route, { foreignKey: "route_id", as: "route" });
  FuelPrice.hasMany(Quote, { foreignKey: "fuel_price_id", as: "quotes" });
  Quote.belongsTo(FuelPrice, { foreignKey: "fuel_price_id", as: "fuel_price" });

  Quote.hasOne(Booking, { foreignKey: "quote_id", as: "booking" });
  Booking.belongsTo(Quote, { foreignKey: "quote_id", as: "quote" });
  Booking.belongsTo(User, { foreignKey: "customer_id", as: "customer" });
  Booking.belongsTo(Transporter, { foreignKey: "transporter_id", as: "transporter" });
  Booking.belongsTo(Vehicle, { foreignKey: "vehicle_id", as: "vehicle" });
  Booking.hasMany(Payment, { foreignKey: "booking_id", as: "payments" });
  Payment.belongsTo(Booking, { foreignKey: "booking_id", as: "booking" });
  Payment.belongsTo(User, { foreignKey: "customer_id", as: "customer" });

  Booking.hasMany(Payout, { foreignKey: "booking_id", as: "payouts" });
  Payout.belongsTo(Booking, { foreignKey: "booking_id", as: "booking" });
  Payout.belongsTo(Transporter, { foreignKey: "transporter_id", as: "transporter" });

  Booking.hasMany(LedgerEntry, { foreignKey: "booking_id", as: "ledger_entries" });
  LedgerEntry.belongsTo(Booking, { foreignKey: "booking_id", as: "booking" });
  LedgerEntry.belongsTo(User, { foreignKey: "user_id", as: "user" });
  LedgerEntry.belongsTo(Transporter, { foreignKey: "transporter_id", as: "transporter" });

  Booking.hasMany(Delivery, { foreignKey: "booking_id", as: "deliveries" });
  Delivery.belongsTo(Booking, { foreignKey: "booking_id", as: "booking" });
  Delivery.belongsTo(Transporter, { foreignKey: "transporter_id", as: "transporter" });
  Delivery.belongsTo(Vehicle, { foreignKey: "vehicle_id", as: "vehicle" });
  Delivery.belongsTo(User, { foreignKey: "driver_user_id", as: "driver" });

  Delivery.hasMany(DeliveryProof, { foreignKey: "delivery_id", as: "proofs" });
  DeliveryProof.belongsTo(Delivery, { foreignKey: "delivery_id", as: "delivery" });

  Booking.hasMany(TrackingEvent, { foreignKey: "booking_id", as: "tracking_events" });
  TrackingEvent.belongsTo(Booking, { foreignKey: "booking_id", as: "booking" });
  Delivery.hasMany(TrackingEvent, { foreignKey: "delivery_id", as: "tracking_events" });
  TrackingEvent.belongsTo(Delivery, { foreignKey: "delivery_id", as: "delivery" });

  Booking.hasMany(Review, { foreignKey: "booking_id", as: "reviews" });
  Review.belongsTo(Booking, { foreignKey: "booking_id", as: "booking" });
  Review.belongsTo(User, { foreignKey: "reviewer_user_id", as: "reviewer" });
  Review.belongsTo(Transporter, { foreignKey: "reviewee_transporter_id", as: "reviewee_transporter" });
  Review.belongsTo(User, { foreignKey: "reviewee_driver_user_id", as: "reviewee_driver" });

  Booking.hasMany(JobOffer, { foreignKey: "booking_id", as: "job_offers" });
  JobOffer.belongsTo(Booking, { foreignKey: "booking_id", as: "booking" });
  User.hasMany(JobOffer, { foreignKey: "driver_user_id", as: "job_offers" });
  JobOffer.belongsTo(User, { foreignKey: "driver_user_id", as: "driver" });

  User.hasMany(Notification, { foreignKey: "user_id", as: "notifications" });
  Notification.belongsTo(User, { foreignKey: "user_id", as: "user" });
  User.hasMany(AuditLog, { foreignKey: "actor_user_id", as: "audit_logs" });
  AuditLog.belongsTo(User, { foreignKey: "actor_user_id", as: "actor" });

  Booking.hasMany(Invoice, { foreignKey: "booking_id", as: "invoices" });
  Invoice.belongsTo(Booking, { foreignKey: "booking_id", as: "booking" });
  User.hasMany(Invoice, { foreignKey: "customer_id", as: "invoices" });
  Invoice.belongsTo(User, { foreignKey: "customer_id", as: "customer" });
  Booking.hasMany(Dispute, { foreignKey: "booking_id", as: "disputes" });
  Dispute.belongsTo(Booking, { foreignKey: "booking_id", as: "booking" });
  Delivery.hasMany(Dispute, { foreignKey: "delivery_id", as: "disputes" });

  User.hasMany(ChatConversation, { foreignKey: "user_id", as: "chat_conversations" });
  ChatConversation.belongsTo(User, { foreignKey: "user_id", as: "user" });
  ChatConversation.belongsTo(User, { foreignKey: "assigned_admin_id", as: "assigned_admin" });
  ChatConversation.hasMany(ChatMessage, { foreignKey: "conversation_id", as: "messages" });
  ChatMessage.belongsTo(ChatConversation, { foreignKey: "conversation_id", as: "conversation" });
  ChatConversation.hasMany(SupportTicket, { foreignKey: "conversation_id", as: "tickets" });
  SupportTicket.belongsTo(ChatConversation, { foreignKey: "conversation_id", as: "conversation" });
  SupportTicket.belongsTo(User, { foreignKey: "user_id", as: "requester" });
  SupportTicket.belongsTo(Booking, { foreignKey: "booking_id", as: "booking" });
};

const initializeModels = async () => {
  const orderedModels = [
    User,
    UserAddress,
    Transporter,
    TransporterMember,
    DriverProfile,
    DriverPaymentAccount,
    VehicleType,
    VehicleMake,
    VehicleModelCatalog,
    VehicleModelSpec,
    Vehicle,
    VehicleDocument,
    VehicleAvailability,
    TransportRequest,
    CargoItem,
    CargoImage,
    CargoEstimate,
    Goods,
    ImageEstimate,
    WeightVerification,
    Route,
    FuelPrice,
    VehicleCostProfile,
    PricingRule,
    Quote,
    Booking,
    Payment,
    Payout,
    LedgerEntry,
    Delivery,
    DeliveryProof,
    TrackingEvent,
    Review,
    Notification,
    AuditLog,
    JobOffer,
    Invoice,
    Dispute,
    ChatConversation,
    ChatMessage,
    SupportTicket,
    KnowledgeArticle,
  ];

  const shouldSync = String(process.env.DB_SYNC || "").toLowerCase() === "true";
  const shouldAlter = String(process.env.DB_SYNC_ALTER || "").toLowerCase() === "true";

  if (!shouldSync) {
    console.log("DB sync skipped (DB_SYNC=false)");
    return;
  }

  for (const model of orderedModels) {
    await model.sync({ alter: shouldAlter });
  }
};

module.exports = {
  ...models,
  setupAssociations,
  initializeModels,
};
