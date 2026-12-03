import {SfuExtended} from "../../../src";
import {connect, waitForEvent, waitForUsers} from "../../util/utils";
import {TEST_USER_0, TEST_USER_1, TEST_USER_2} from "../../util/constants";
import {MessageTargetEntityType, SfuEvent, UnseenMarkAdded, UnseenMarksRemoved} from "../../../src/sdk/constants";

describe("unseen reactions", () => {
    let bob: SfuExtended;
    let alice: SfuExtended;
    let kiri: SfuExtended;
    beforeEach(async () => {
        const users = await waitForUsers();
        bob = users.bob;
        alice = users.alice;
        kiri = await connect(TEST_USER_2);
    });
    afterEach(async () => {
        await bob.disconnect();
        await alice.disconnect();
        await kiri.disconnect();
    });

    const createGroup = async () => {
        const chat = await bob.createChat({members: [TEST_USER_0.username, TEST_USER_1.username, TEST_USER_2.username]});
        const target = {targetEntityType: MessageTargetEntityType.CHAT, targetEntityId: {chatId: chat.id}};
        const first = await bob.sendMessage({...target, body: "first"});
        const second = await bob.sendMessage({...target, body: "second"});
        return {chat, target, first, second};
    };

    const queueOf = async (user: SfuExtended, target: object) => (await user.getUnseenReactions(target as never)).marks
        .map((mark) => mark.messageId);


    it("should keep one entry per message in the order the reactions came", async () => {
        const {chat, target, first, second} = await createGroup();
        const added = waitForEvent<UnseenMarkAdded>(bob, SfuEvent.UNSEEN_REACTION_ADDED);
        await alice.addReactionOnMessage({...target, messageId: second.id, reaction: "👍"});
        expect((await added).messageId).toEqual(second.id);
        await kiri.addReactionOnMessage({...target, messageId: first.id, reaction: "👍"});
        await alice.addReactionOnMessage({...target, messageId: second.id, reaction: "🔥"});
        await bob.addReactionOnMessage({...target, messageId: first.id, reaction: "🔥"});

        expect(await queueOf(bob, target)).toEqual([second.id, first.id]);
        await bob.deleteChat(chat);
    });

    it("should not count a reaction of the author on an own message", async () => {
        const {chat, target, first} = await createGroup();
        await bob.addReactionOnMessage({...target, messageId: first.id, reaction: "👍"});

        expect(await queueOf(bob, target)).toEqual([]);
        await bob.deleteChat(chat);
    });

    it("should drop a message when no reaction of another member is left", async () => {
        const {chat, target, first} = await createGroup();
        await alice.addReactionOnMessage({...target, messageId: first.id, reaction: "👍"});
        await kiri.addReactionOnMessage({...target, messageId: first.id, reaction: "👍"});
        await alice.removeReactionOnMessage({...target, messageId: first.id, reaction: "👍"});
        expect(await queueOf(bob, target)).toEqual([first.id]);

        const removed = waitForEvent<UnseenMarksRemoved>(bob, SfuEvent.UNSEEN_REACTIONS_REMOVED);
        await kiri.removeReactionOnMessage({...target, messageId: first.id, reaction: "👍"});

        expect((await removed).messageIds).toEqual([first.id]);
        expect(await queueOf(bob, target)).toEqual([]);
        await bob.deleteChat(chat);
    });

    it("should drop a deleted message", async () => {
        const {chat, target, first} = await createGroup();
        await alice.addReactionOnMessage({...target, messageId: first.id, reaction: "👍"});
        await bob.deleteMessage({...target, messageId: first.id});

        expect(await queueOf(bob, target)).toEqual([]);
        await bob.deleteChat(chat);
    });

    it("should take seen messages out and tell the other sessions of the user", async () => {
        const {chat, target, first, second} = await createGroup();
        await alice.addReactionOnMessage({...target, messageId: first.id, reaction: "👍"});
        await alice.addReactionOnMessage({...target, messageId: second.id, reaction: "👍"});
        const bobElsewhere = await connect(TEST_USER_0);
        try {
            const removed = waitForEvent<UnseenMarksRemoved>(bobElsewhere, SfuEvent.UNSEEN_REACTIONS_REMOVED);
            const answer = await bob.markReactionsSeen({...target, messageIds: [first.id]});

            expect(answer.messageIds).toEqual([first.id]);
            expect((await removed).messageIds).toEqual([first.id]);
            expect(await queueOf(bob, target)).toEqual([second.id]);
        } finally {
            await bobElsewhere.disconnect();
        }
        await bob.deleteChat(chat);
    });

    it("should reject a request the server fails", async () => {
        const {chat, target, first} = await createGroup();

        await expect(bob.getUnseenReactions({targetEntityType: MessageTargetEntityType.CHAT} as never)).rejects.toBeTruthy();
        await expect(bob.markReactionsSeen({...target} as never)).rejects.toBeTruthy();
        expect(await queueOf(bob, target)).toEqual([]);
        await alice.addReactionOnMessage({...target, messageId: first.id, reaction: "👍"});
        expect(await queueOf(bob, target)).toEqual([first.id]);
        await bob.deleteChat(chat);
    });

    it("should not queue a reaction for an author removed from the chat", async () => {
        const {chat, target} = await createGroup();
        const kiriWrites = await kiri.sendMessage({...target, body: "kiri's"});
        await bob.removeMemberFromChat({id: chat.id, member: TEST_USER_2.username});

        await alice.addReactionOnMessage({...target, messageId: kiriWrites.id, reaction: "👍"});

        const {entities} = await kiri.getAllUnseenMarks();
        expect(entities.map((entity) => entity.targetEntityId.chatId)).not.toContain(chat.id);
        await bob.deleteChat(chat);
    });
});
