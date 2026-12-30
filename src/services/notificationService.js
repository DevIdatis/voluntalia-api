const roles = require('../constants/roles');
const { NotFoundError } = require('../errors/errorTypes');
const { User, Notification } = require('../models');
const emailService = require('./emailService');
const sendInBackground = require('../utils/sendInBackground');
const { findPage } = require('../utils/pagination');

const RECIPIENT = { attributes: ['id', 'name', 'email'], include: { association: 'preferences' } };

// * Also by email, to those who have not turned it off (on by default)
const notifyByEmail = (senderId, message, receivers) => {
    if (!emailService.isConfigured()) return;

    const recipients = receivers.filter((user) => user.preferences?.email_notifications ?? true);
    if (!recipients.length) return;

    sendInBackground('notification', senderId, async () => {
        const sender = await User.findByPk(senderId, { attributes: ['name'] });
        await emailService.sendNotificationEmails(recipients, sender.name, message);
    });
};

exports.sendAllVolunteer = async (senderId, message) => {
    const volunteers = await User.findAll({
        ...RECIPIENT,
        where: { role: roles.VOLUNTEER, is_active: true },
    });

    const notifications = volunteers.map(v => ({
        sender_id: senderId,
        receiver_id: v.id,
        message,
    }));

    await Notification.bulkCreate(notifications);
    notifyByEmail(senderId, message, volunteers);

    return {count: volunteers.length};
}

exports.sendToUser = async(senderId, message, receiver_id) => {
    const receiver = await User.findOne({
      ...RECIPIENT,
      where: { id: receiver_id, is_active: true },
    });
    if (!receiver) throw new NotFoundError('Receiver not found');

    await Notification.create({
      sender_id: senderId,
      receiver_id,
      message,
    });
    notifyByEmail(senderId, message, [receiver]);
}

// * Newest first. `unread` counts all of them, not only the ones on the page
exports.get = async(receiver_id, filters) => {
    const { rows, pagination } = await findPage(Notification, filters, {
      where: { receiver_id },
      attributes: ['id', 'message', 'is_read', 'created_at'],
      include: {
        model: User,
        as: 'sender',
        attributes: ['name'],
      },
      order: [['created_at', 'DESC'], ['id', 'ASC']],
    });
    const unread = await Notification.count({ where: { receiver_id, is_read: false } });

    const data = rows.map(n => ({
      id: n.id,
      message: n.message,
      is_read: n.is_read,
      created_at: n.created_at,
      sender_name: n.sender?.name ?? null,
    }));
    return { data, pagination, unread };
}

exports.readNotification = async(id, receiver_id) => {
    const [affectedRows] = await Notification.update(
      { is_read: true },
      { where: { id, receiver_id } }
    );

    if (!affectedRows) {
      throw new NotFoundError('Notification not found');
    }
}