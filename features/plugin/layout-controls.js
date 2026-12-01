/** Chat panel, side rails, responsive layout and floating panel controls. */
(function registerFeatureModule(global) {
  "use strict";

  global.WSMudPlugin.registerFeature("layout-controls", function install(context) {
    const { WG, G, UI, legacy, messageAppend } = context;
    const recoveryAction = ".room-commands > [cmd='liaoshang'], .item-commands > [cmd='liaoshang']";
    let forceRequest = null;
    let recoveryObserver;

    const chatCommands = [
      ["go", "前往出口", true],
      ["look", "查看当前地点"],
      ["score", "查看角色属性"],
      ["pack", "打开背包"],
      ["cha", "查看技能"],
      ["tasks", "查看任务"],
      ["dazuo", "打坐"],
      ["liaoshang", "疗伤"],
      ["state stop", "停止当前行动"],
      ["state info", "查看当前状态"],
      ["jh", "打开江湖"],
    ];
    const directions = {
      north: "北", south: "南", east: "东", west: "西",
      northeast: "东北", northwest: "西北", southeast: "东南", southwest: "西南",
      northup: "北上", southup: "南上", eastup: "东上", westup: "西上",
      northdown: "北下", southdown: "南下", eastdown: "东下", westdown: "西下",
      up: "上", down: "下", enter: "进入", out: "出去",
    };

    function getChatCommandSuggestions(value) {
      const text = value.trimStart();
      if (!text.startsWith("/")) return [];
      const query = text.slice(1).trimStart().toLowerCase().replace(/\s+/g, " ");
      if (query.startsWith("go ")) {
        const exits = global.Process?.room_exits;
        const available = exits && typeof exits === "object"
          ? Object.keys(exits).filter(direction => exits[direction])
          : G.exits instanceof Map ? [...G.exits.keys()] : Object.keys(directions);
        const prefix = query.slice(3);
        return available.filter(direction =>
          Object.hasOwn(directions, direction) && direction.startsWith(prefix)
        ).map(direction => ["go " + direction, directions[direction]]);
      }
      return chatCommands.filter(([command, , takesArgument]) =>
        command.startsWith(query) && (command !== query || takesArgument)
      );
    }

    function installChatCommandSuggestions(input) {
      const list = document.createElement("ul");
      list.id = "WG_chat_command_suggestions";
      list.className = "WG_chat_command_suggestions";
      list.setAttribute("role", "listbox");
      list.setAttribute("aria-label", "指令候选");
      list.hidden = true;
      input.parentElement.prepend(list);
      input.setAttribute("role", "combobox");
      input.setAttribute("aria-controls", list.id);
      input.setAttribute("aria-autocomplete", "list");
      input.setAttribute("aria-expanded", "false");
      let matches = [];
      let selected = 0;

      function close() {
        matches = [];
        list.hidden = true;
        input.setAttribute("aria-expanded", "false");
        input.removeAttribute("aria-activedescendant");
      }

      function select(index) {
        selected = index;
        for (const [i, option] of Array.from(list.children).entries())
          option.setAttribute("aria-selected", String(i === index));
        const option = list.children[index];
        input.setAttribute("aria-activedescendant", option.id);
        option.scrollIntoView({block: "nearest"});
      }

      function refresh() {
        const isCommand = input.value.trimStart().startsWith("/");
        input.toggleAttribute("data-wxm-chat-command", isCommand);
        if (document.activeElement !== input || !isCommand) return close();
        matches = getChatCommandSuggestions(input.value);
        if (!matches.length) return close();
        list.replaceChildren(...matches.map(([command, description], index) => {
          const option = document.createElement("li");
          const name = document.createElement("code");
          const label = document.createElement("span");
          option.id = list.id + "-" + index;
          option.dataset.index = index;
          option.setAttribute("role", "option");
          name.textContent = "/" + command;
          label.textContent = description;
          option.append(name, label);
          return option;
        }));
        list.hidden = false;
        input.setAttribute("aria-expanded", "true");
        select(0);
      }

      function complete(index) {
        const [command, , takesArgument] = matches[index];
        input.value = "/" + command + (takesArgument ? " " : "");
        input.setSelectionRange(input.value.length, input.value.length);
        if (takesArgument) refresh();
        else close();
      }

      $(input).on("input focus compositionend", refresh).on("blur", close);
      input.addEventListener("keydown", event => {
        if (list.hidden || event.isComposing || event.keyCode === 229 ||
            event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        if (event.key === "Escape") close();
        else if (event.key === "Tab") complete(selected);
        else if (event.key === "ArrowDown") select((selected + 1) % matches.length);
        else if (event.key === "ArrowUp") select((selected + matches.length - 1) % matches.length);
        else return;
        event.preventDefault();
        event.stopPropagation();
      });
      list.addEventListener("pointerdown", event => event.preventDefault());
      list.addEventListener("click", event => {
        const option = event.target.closest("[data-index]");
        if (option && !list.hidden) complete(Number(option.dataset.index));
      });
    }

    function finishForceRequest(message) {
      if (!forceRequest) return;
      clearTimeout(forceRequest.timer);
      WG.remove_hook(forceRequest.hook);
      forceRequest = null;
      $(".WG_low_hp_button").prop("disabled", false);
      if (message) messageAppend(message);
    }

    function resetForce() {
      if (forceRequest) return;
      if (G.id == null || !G.connected) {
        messageAppend("请先连接游戏，再使用残血。");
        return;
      }
      if (G.in_fight) {
        messageAppend("请在战斗结束后使用残血。");
        return;
      }
      const role = String(G.id);
      const ownSkills = data => data.dialog === "skills" &&
        !data.master && !data.follower && data.from == null;
      const request = { skill: null, hook: null, timer: null };
      forceRequest = request;
      $(".WG_low_hp_button").prop("disabled", true);
      request.hook = WG.add_hook(["dialog", "login"], function (data) {
        if (data.type === "login" || String(G.id) !== role || !G.connected) {
          finishForceRequest();
          return;
        }
        if (!ownSkills(data)) return;
        if (request.skill) {
          if (data.id === "force" && data.enable === request.skill) finishForceRequest();
          return;
        }
        if (!Array.isArray(data.items)) return;
        const skill = data.items.find(item => item?.id === "force")?.enable_skill;
        if (typeof skill !== "string" || skill === "none" || !/^[a-z0-9_-]+$/i.test(skill)) {
          finishForceRequest("当前未读到已装备的内功，没有执行残血。");
          return;
        }
        if (G.in_fight) {
          finishForceRequest("请在战斗结束后使用残血。");
          return;
        }
        request.skill = skill;
        clearTimeout(request.timer);
        request.timer = setTimeout(() => finishForceRequest("未确认内功已装回，请查看技能页。"), 5000);
        WG.Send(["enable force none", "enable force " + skill]).catch(() => {
          if (forceRequest === request) finishForceRequest("发送失败，请查看技能页确认内功状态。");
        });
      });
      request.timer = setTimeout(() => finishForceRequest("未收到当前技能列表，没有执行残血。"), 5000);
      WG.suppressNextResponse(
        data => forceRequest === request && ownSkills(data) && Array.isArray(data.items),
        5000,
      );
      WG.Send("cha").catch(() => {
        if (forceRequest === request) finishForceRequest("无法读取技能列表，没有执行残血。");
      });
    }

    function addRecoveryButton(heal) {
      const row = heal.parentElement;
      if (!row.querySelector(":scope > [cmd='dazuo']") || row.querySelector(":scope > .WG_low_hp_button")) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "WG_low_hp_button";
      if (row.matches(".room-commands")) button.classList.add("act-item");
      button.textContent = "残血";
      button.title = "卸下当前内功，再装回同一门内功";
      button.disabled = Boolean(forceRequest);
      button.addEventListener("click", function () {
        button.blur();
        resetForce();
      });
      heal.after(button);
    }

    function scanRecoveryActions(root) {
      if (root.matches(recoveryAction)) addRecoveryButton(root);
      root.querySelectorAll(recoveryAction).forEach(addRecoveryButton);
    }

    Object.assign(WG, {
      initManualControls: function () {
        scanRecoveryActions(document.documentElement);
        if (recoveryObserver) return;
        recoveryObserver = new MutationObserver(records => {
          for (const record of records) {
            if (record.target.nodeType === Node.ELEMENT_NODE &&
                record.target.matches(".room-commands, .item-commands")) {
              scanRecoveryActions(record.target);
            }
            for (const node of record.addedNodes) {
              if (node.nodeType === Node.ELEMENT_NODE) scanRecoveryActions(node);
            }
          }
        });
        recoveryObserver.observe(document.body, { childList: true, subtree: true });
      },
      showhidebtn: function () {
        if ($(".WG_button").css("display") === "none") {
          window.localStorage.setItem("closeBtn", "false");
          $(".WG_button").show();
        } else {
          window.localStorage.setItem("closeBtn", "true");
          $(".WG_button").hide();
        }
      },
      switchReversal: function (element) {
        return element.hasClass("on") ? "关" : "开";
      },
      chatDrawerStorageKey: "WG_chat_drawer_collapsed",
      setChatDrawerCollapsed: function (collapsed, persist) {
        if (!WG.isPluginFeatureEnabled("chatDrawer")) collapsed = false;
        collapsed = Boolean(collapsed);
        var container = $(".container").first(),
          toggle = container.find(".WG_chat_drawer_toggle").first();
        if (!container.length || !toggle.length) return;
        container.toggleClass("WG_chat_drawer_collapsed", collapsed);
        toggle
          .attr("aria-expanded", String(!collapsed))
          .attr("title", collapsed ? "展开聊天栏" : "收起聊天栏")
          .attr("aria-label", collapsed ? "展开聊天栏" : "收起聊天栏")
          .text(collapsed ? "聊天" : "收起");
        container
          .find(".WG_chat_drawer_resizer")
          .attr("aria-hidden", String(collapsed))
          .attr("tabindex", collapsed ? "-1" : "0");
        if (persist)
          window.localStorage.setItem(
            WG.chatDrawerStorageKey,
            collapsed ? "1" : "0",
          );
        if (
          !collapsed &&
          typeof Process != "undefined" &&
          Process.channel &&
          Process.channel.scroll2end
        )
          Process.channel.scroll2end();
      },
      chatDrawerHeightKey: "WG_chat_drawer_height",
      applyChatDrawerHeight: function (height, persist) {
        height = Math.max(12, Math.min(70, Number(height) || 32));
        WG.chatDrawerHeight = height;
        document.documentElement.style.setProperty(
          "--WG-chat-drawer-height",
          height + "vh",
        );
        $(".WG_chat_drawer_resizer").attr("aria-valuenow", Math.round(height));
        if (persist)
          window.localStorage.setItem(WG.chatDrawerHeightKey, String(height));
      },
      restoreChatDrawerHeight: function () {
        var savedHeight = Number(
          window.localStorage.getItem(WG.chatDrawerHeightKey),
        );
        WG.applyChatDrawerHeight(
          Number.isFinite(savedHeight) && savedHeight ? savedHeight : 32,
          false,
        );
      },
      initChatDrawerResizer: function (shell, bottomBar) {
        var resizer = shell.children(".WG_chat_drawer_resizer").first(),
          dragState = null;
        if (!resizer.length)
          resizer = $(
            '<div class="WG_chat_drawer_resizer" role="separator" aria-label="调整聊天区域高度" aria-orientation="horizontal" aria-valuemin="12" aria-valuemax="70" tabindex="0"></div>',
          ).prependTo(shell);
        WG.restoreChatDrawerHeight();
        resizer
          .off(".WG_chat_drawer_resize")
          .on("pointerdown.WG_chat_drawer_resize", function (event) {
            var pointerEvent = event.originalEvent;
            if (pointerEvent.button != null && pointerEvent.button !== 0) return;
            dragState = {
              pointerId: pointerEvent.pointerId,
              handle: this,
            };
            $(this).addClass("WG_dragging");
            $(document.body).addClass("WG_resizing_chat_drawer");
            this.setPointerCapture && this.setPointerCapture(pointerEvent.pointerId);
            event.preventDefault();
            event.stopPropagation();
          })
          .on("pointermove.WG_chat_drawer_resize", function (event) {
            var pointerEvent = event.originalEvent;
            if (!dragState || pointerEvent.pointerId !== dragState.pointerId) return;
            var bottomBarTop = bottomBar[0].getBoundingClientRect().top,
              height =
                ((bottomBarTop - pointerEvent.clientY) * 100) /
                window.innerHeight;
            WG.applyChatDrawerHeight(height, false);
            event.preventDefault();
          })
          .on(
            "pointerup.WG_chat_drawer_resize pointercancel.WG_chat_drawer_resize",
            function (event) {
              var pointerEvent = event.originalEvent;
              if (!dragState || pointerEvent.pointerId !== dragState.pointerId)
                return;
              $(dragState.handle).removeClass("WG_dragging");
              $(document.body).removeClass("WG_resizing_chat_drawer");
              WG.applyChatDrawerHeight(WG.chatDrawerHeight, true);
              dragState = null;
            },
          )
          .on("dblclick.WG_chat_drawer_resize", function (event) {
            WG.applyChatDrawerHeight(32, true);
            event.preventDefault();
          })
          .on("keydown.WG_chat_drawer_resize", function (event) {
            if (event.key != "ArrowUp" && event.key != "ArrowDown") return;
            WG.applyChatDrawerHeight(
              WG.chatDrawerHeight + (event.key == "ArrowUp" ? 2 : -2),
              true,
            );
            event.preventDefault();
          });
      },
      middleSplitRatioKey: "WG_middle_split_ratio",
      applyMiddleSplitRatio: function (ratio, persist) {
        ratio = Math.max(15, Math.min(85, Number(ratio) || 45));
        WG.middleSplitRatio = ratio;
        $(".container").addClass("WG_middle_split_managed");
        document.documentElement.style.setProperty(
          "--WG-room-panel-share",
          String(ratio),
        );
        document.documentElement.style.setProperty(
          "--WG-message-panel-share",
          String(100 - ratio),
        );
        document.documentElement.style.setProperty(
          "--WG-middle-split-position",
          ratio + "%",
        );
        $(".WG_message_boundary_resizer").attr(
          "aria-valuenow",
          Math.round(ratio),
        );
        if (persist)
          window.localStorage.setItem(
            WG.middleSplitRatioKey,
            String(ratio),
          );
      },
      resetMiddleSplitRatio: function (persist) {
        WG.applyMiddleSplitRatio(45, false);
        if (persist) window.localStorage.removeItem(WG.middleSplitRatioKey);
      },
      restoreMiddleSplitRatio: function () {
        window.localStorage.removeItem("WG_message_boundary_offset");
        window.localStorage.removeItem("WG_room_panel_height");
        var savedRatio = window.localStorage.getItem(WG.middleSplitRatioKey);
        savedRatio == null
          ? WG.resetMiddleSplitRatio(false)
          : WG.applyMiddleSplitRatio(Number(savedRatio), false);
      },
      initRoomInfoBoundaryResizer: function (
        controls,
        roomPanel,
        messagePanel,
      ) {
        var resizer = controls
            .children(".WG_message_boundary_resizer")
            .first(),
          dragState = null;
        if (!resizer.length)
          resizer = $(
            '<div class="WG_message_boundary_resizer" role="separator" aria-label="调整人物列表与信息栏边界" aria-orientation="horizontal" aria-valuemin="15" aria-valuemax="85" tabindex="0"></div>',
          ).appendTo(controls);
        roomPanel.css({ flex: "", "max-height": "", "overflow-y": "" });
        messagePanel.css("margin-bottom", "");
        WG.restoreMiddleSplitRatio();
        resizer
          .off(".WG_message_boundary_resize")
          .on("pointerdown.WG_message_boundary_resize", function (event) {
            var pointerEvent = event.originalEvent;
            if (pointerEvent.button != null && pointerEvent.button !== 0) return;
            var roomRect = roomPanel[0].getBoundingClientRect(),
              messageRect = messagePanel[0].getBoundingClientRect();
            if (messageRect.bottom <= roomRect.top) return;
            dragState = {
              pointerId: pointerEvent.pointerId,
              splitTop: roomRect.top,
              splitHeight: messageRect.bottom - roomRect.top,
              handle: this,
            };
            $(this).addClass("WG_dragging");
            $(document.body).addClass("WG_resizing_message_boundary");
            this.setPointerCapture && this.setPointerCapture(pointerEvent.pointerId);
            event.preventDefault();
            event.stopPropagation();
          })
          .on("pointermove.WG_message_boundary_resize", function (event) {
            var pointerEvent = event.originalEvent;
            if (!dragState || pointerEvent.pointerId !== dragState.pointerId) return;
            WG.applyMiddleSplitRatio(
              ((pointerEvent.clientY - dragState.splitTop) * 100) /
                dragState.splitHeight,
              false,
            );
            event.preventDefault();
          })
          .on(
            "pointerup.WG_message_boundary_resize pointercancel.WG_message_boundary_resize",
            function (event) {
              var pointerEvent = event.originalEvent;
              if (!dragState || pointerEvent.pointerId !== dragState.pointerId)
                return;
              $(dragState.handle).removeClass("WG_dragging");
              $(document.body).removeClass("WG_resizing_message_boundary");
              WG.applyMiddleSplitRatio(WG.middleSplitRatio, true);
              dragState = null;
            },
          )
          .on("dblclick.WG_message_boundary_resize", function (event) {
            WG.resetMiddleSplitRatio(true);
            event.preventDefault();
          })
          .on("keydown.WG_message_boundary_resize", function (event) {
            if (event.key != "ArrowUp" && event.key != "ArrowDown") return;
            WG.applyMiddleSplitRatio(
              WG.middleSplitRatio + (event.key == "ArrowDown" ? 2 : -2),
              true,
            );
            event.preventDefault();
          });
      },
      initChatDrawer: function () {
        var container = $(".container").first(),
          bottomBar = container.children(".bottom-bar").first(),
          shell = bottomBar.children(".WG_chat_drawer_shell").first(),
          middleSplit = container.children(".WG_middle_split").first(),
          channel = shell.children(".channel").first(),
          messagePanel = middleSplit.children(".content-message").first(),
          roomPanel = middleSplit.children(".content-room").first();
        if (!messagePanel.length)
          messagePanel = container.children(".content-message").first();
        if (!roomPanel.length)
          roomPanel = container.children(".content-room").first();
        if (!channel.length) channel = container.children(".channel").first();
        if (!channel.length) channel = middleSplit.children(".channel").first();
        if (
          !container.length ||
          !bottomBar.length ||
          !channel.length ||
          !messagePanel.length ||
          !roomPanel.length
        )
          return;
        if (!shell.length)
          shell = $('<div class="WG_chat_drawer_shell"></div>').prependTo(
            bottomBar,
          );
        if (!channel.parent().is(shell)) channel.appendTo(shell);
        shell.attr("aria-hidden", "true").hide();
        channel.attr("id", "WG_chat_drawer_content");
        if (!middleSplit.length)
          middleSplit = $('<div class="WG_middle_split"></div>').insertBefore(
            roomPanel,
          );
        if (!roomPanel.parent().is(middleSplit)) roomPanel.appendTo(middleSplit);
        if (!messagePanel.parent().is(middleSplit))
          messagePanel.appendTo(middleSplit);
        shell.children(".WG_chat_drawer_bar").remove();
        var controls = middleSplit
          .children(".WG_info_panel_controls")
          .first();
        if (!controls.length)
          controls = messagePanel
            .children(".WG_info_panel_controls")
            .first();
        if (!controls.length)
          controls = $('<div class="WG_info_panel_controls"></div>').appendTo(
            middleSplit,
          );
        else if (!controls.parent().is(middleSplit))
          controls.appendTo(middleSplit);
        controls.children(".WG_chat_drawer_toggle").remove();
        WG.initRoomInfoBoundaryResizer(controls, roomPanel, messagePanel);
        shell.children(".WG_chat_drawer_resizer").remove();
        container.addClass("WG_chat_drawer_collapsed");
      },
      isSideChatPanelOpen: function () {
        return $(".WG_side_rail_right").hasClass("WG_side_chat_open");
      },
      renderSideChatFilters: function () {
        var filters = $(".WG_side_chat_filters").first(),
          definitions =
            typeof Dialog != "undefined" &&
            Dialog.channel &&
            Dialog.channel.footer
              ? Dialog.channel.footer
              : [
                  ["全部", ""],
                  ["世界", "chat"],
                  ["队伍", "tm"],
                  ["门派", "fam"],
                  ["全区", "es"],
                  ["帮派", "pty"],
                  ["系统", "sys"],
                ],
          selected =
            typeof Dialog != "undefined" && Dialog.channel
              ? Dialog.channel.select_item || ""
              : "";
        if (!filters.length) return;
        filters.empty();
        for (var index = 0; index < definitions.length; index++) {
          var item = definitions[index];
          $("<button>")
            .attr({
              type: "button",
              class:
                "WG_side_chat_filter" +
                (item[1] == selected ? " is-selected" : ""),
              "data-channel-filter": item[1],
              "aria-pressed": String(item[1] == selected),
            })
            .text(item[0])
            .appendTo(filters);
        }
      },
      ensureSideChatComposer: function () {
        var host = $(".WG_side_chat_panel_host").first(),
          composer = host.children(".WG_side_chat_composer").first();
        if (!host.length) return $();
        if (!composer.length) {
          composer = $(
            '<div class="WG_side_chat_composer" data-channel="chat"><div class="WG_side_chat_channels" role="toolbar" aria-label="发送频道"><button type="button" data-chat-channel="chat" class="is-selected">世界</button><button type="button" data-chat-channel="tm">队伍</button><button type="button" data-chat-channel="fam">门派</button><button type="button" data-chat-channel="say">房间</button><button type="button" data-chat-channel="es">全区</button><button type="button" data-chat-channel="pty">帮派</button></div><div class="WG_side_chat_input_row"><input class="WG_side_chat_input" type="text" autocomplete="off" aria-label="聊天或游戏指令" placeholder="聊天，/ 输入指令"><button class="WG_side_chat_send" type="button">发送</button></div></div>',
          ).appendTo(host);
          installChatCommandSuggestions(composer[0].querySelector(".WG_side_chat_input"));
        }
        composer
          .off("click.WG_side_chat_composer keydown.WG_side_chat_composer")
          .on(
            "click.WG_side_chat_composer",
            "[data-chat-channel]",
            function () {
              var button = $(this),
                channel = button.attr("data-chat-channel") || "chat";
              composer.attr("data-channel", channel);
              button
                .addClass("is-selected")
                .attr("aria-pressed", "true")
                .siblings()
                .removeClass("is-selected")
                .attr("aria-pressed", "false");
              composer.find(".WG_side_chat_input").focus();
            },
          )
          .on("click.WG_side_chat_composer", ".WG_side_chat_send", function () {
            WG.sendSideChatMessage(composer);
          })
          .on("keydown.WG_side_chat_composer", ".WG_side_chat_input", function (event) {
            if (event.key !== "Enter" || event.isComposing || event.originalEvent?.isComposing ||
                event.originalEvent?.keyCode === 229) return;
            event.preventDefault();
            WG.sendSideChatMessage(composer);
          });
        composer
          .find("[data-chat-channel]")
          .attr("aria-pressed", "false")
          .filter(".is-selected")
          .attr("aria-pressed", "true");
        return composer;
      },
      sendSideChatMessage: function (composer) {
        composer = $(composer).first();
        var input = composer.find(".WG_side_chat_input").first(),
          message = String(input.val() || "").trim(),
          channel = composer.attr("data-channel") || "chat";
        if (!message) return false;
        const isCommand = message.startsWith("/");
        const text = isCommand ? message.slice(1).trim() : message;
        if (!text) return false;
        if (!isCommand && text.length > 100) {
          typeof ReceiveMessage == "function" &&
            ReceiveMessage("<hir>你输入的内容太多了。</hir>");
          return false;
        }
        if (typeof SendCommand != "function") return false;
        SendCommand(isCommand ? text : channel + " " + text);
        input.val("").trigger("input").focus();
        return true;
      },
      restoreSideChatHistory: function () {
        if (
          typeof Process == "undefined" ||
          !Process.ChannelElement ||
          !Process.ChannelElement.length
        )
          return;
        var historyOrigin = $(".WG_chat_history_origin").first();
        if (
          !historyOrigin.length &&
          !Process.ChannelElement.parent().is(".WG_side_chat_history_host")
        )
          return;
        if (typeof Dialog != "undefined" && Dialog.channel)
          Dialog.channel.footerChanged("");
        Process.ChannelElement.removeClass("channel-dialog");
        if (historyOrigin.length && historyOrigin.parent().length)
          Process.ChannelElement.insertAfter(historyOrigin);
        else {
          var shell = $(
            ".container > .bottom-bar > .WG_chat_drawer_shell",
          ).first();
          if (shell.length) Process.ChannelElement.appendTo(shell);
          else Process.ChannelElement.insertBefore(".content-message");
        }
        Process.channel &&
          Process.channel.scroll2end &&
          Process.channel.scroll2end();
      },
      setSideChatPanelOpen: function (open) {
        var rail = $(".WG_side_rail_right").first(),
          actions = rail.children(".WG_side_dashboard_actions").first(),
          view = rail.children(".WG_side_chat_view").first(),
          historyHost = view.children(".WG_side_chat_history_host").first(),
          historyOrigin = $(".WG_chat_history_origin").first(),
          channel =
            typeof Process != "undefined" && Process.ChannelElement
              ? Process.ChannelElement
              : $(),
          composer = WG.ensureSideChatComposer(),
          chatTool = $(".container > .bottom-bar [command='showchat']").first(),
          open = Boolean(open);
        if (
          open &&
          (!WG.isPluginFeatureEnabled("chatDrawer") ||
            !rail.length ||
            !view.length ||
            !historyHost.length ||
            !composer.length)
        )
          return false;
        if (!rail.length || !view.length) return false;
        if (open) {
          WG.renderSideChatFilters();
          if (channel.length) {
            if (!historyOrigin.length) {
              historyOrigin = $(
                '<span class="WG_chat_history_origin" hidden></span>',
              );
              historyOrigin.insertBefore(channel);
            }
            channel.addClass("channel-dialog").appendTo(historyHost);
          }
          rail.addClass("WG_side_chat_open").attr("aria-label", "聊天面板");
          actions.attr("aria-hidden", "true").hide();
          view.prop("hidden", false).attr("aria-hidden", "false");
          chatTool
            .attr({
              "aria-controls": "WG_side_chat_view",
              "aria-expanded": "true",
            })
            .addClass("WG_chat_tool_active");
          composer.find(".WG_side_chat_input").val("").trigger("input").focus();
          WG.restoreFloatingTogglePosition();
        } else {
          composer.find(".WG_side_chat_input").blur();
          WG.restoreSideChatHistory();
          rail
            .removeClass("WG_side_chat_open")
            .attr("aria-label", "右侧信息栏");
          actions.attr("aria-hidden", "false").show();
          view.prop("hidden", true).attr("aria-hidden", "true");
          chatTool
            .attr({
              "aria-controls": "WG_side_chat_view",
              "aria-expanded": "false",
            })
            .removeClass("WG_chat_tool_active");
        }
        channel.length &&
          Process.channel &&
          Process.channel.scroll2end();
        window.isShowChat = open;
        return true;
      },
      toggleSideChatPanel: function () {
        return WG.setSideChatPanelOpen(!WG.isSideChatPanelOpen());
      },
      initChatReplyMenu: function () {
        if (WG.chatReplyMenuInitialized) return;
        WG.chatReplyMenuInitialized = true;
        var menu = $('<div class="WG_chat_reply_menu" hidden><button type="button">回复</button></div>').appendTo(document.body),
          quote = "";
        function close() {
          menu.prop("hidden", true);
          quote = "";
        }
        menu.on("click", "button", function () {
          var text = quote;
          close();
          if (!text) return;
          var input;
          if ($(".WG_side_chat_panel_host").length) {
            if (!WG.isSideChatPanelOpen()) WG.setSideChatPanelOpen(true);
            input = WG.ensureSideChatComposer().find(".WG_side_chat_input").first();
          } else {
            $(".chat-panel").removeClass("hide").show();
            input = $(".sender-box").first();
          }
          if (!input.length) return;
          var value = "回复“" + text + "”：";
          input.val(value).trigger("input");
          input[0].focus();
          input[0].setSelectionRange(value.length, value.length);
        });
        document.addEventListener("contextmenu", function (event) {
          var target = event.target.closest && event.target.closest(".channel .WG_chat_message, .channel pre");
          if (!target) {
            close();
            return;
          }
          var text = target.textContent || "";
          // Overlay clients can still render several messages in one pre.
          if (!target.classList.contains("WG_chat_message")) {
            var caret = document.caretRangeFromPoint && document.caretRangeFromPoint(event.clientX, event.clientY);
            if (!caret || !target.contains(caret.startContainer)) return;
            var prefix = document.createRange();
            prefix.selectNodeContents(target);
            prefix.setEnd(caret.startContainer, caret.startOffset);
            var offset = prefix.toString().length;
            var end = text.indexOf("\n", offset);
            text = text.slice(text.lastIndexOf("\n", Math.max(0, offset - 1)) + 1, end < 0 ? text.length : end);
          }
          text = text.trim().replace(/^【[^】]*】\s*/, "").replace(/[\r\n]+/g, " ").trim();
          if (!text) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          quote = text;
          menu.prop("hidden", false);
          var bounds = menu[0].getBoundingClientRect();
          menu.css({
            left: Math.max(4, Math.min(event.clientX, window.innerWidth - bounds.width - 4)),
            top: Math.max(4, Math.min(event.clientY, window.innerHeight - bounds.height - 4)),
          });
        }, true);
        document.addEventListener("pointerdown", function (event) {
          if (!menu[0].contains(event.target)) close();
        }, true);
        document.addEventListener("keydown", function (event) {
          if (event.key === "Escape") close();
        });
        document.addEventListener("scroll", function (event) {
          if (!menu[0].contains(event.target)) close();
        }, true);
        window.addEventListener("resize", close);
      },
      syncNativeChatPanel: function () {
        var enabled = WG.isPluginFeatureEnabled("chatDrawer"),
          panel = $(".chat-panel");
        panel.toggleClass("WG_legacy_chat_panel", enabled);
        if (enabled) panel.addClass("hide").attr("aria-hidden", "true");
        else panel.removeAttr("aria-hidden");
      },
      initSideChatPanel: function () {
        WG.initChatReplyMenu();
        WG.syncNativeChatPanel();
        if (!WG.sideChatEntryCaptureHandler) {
          WG.sideChatEntryCaptureHandler = function (event) {
            var target = event.target.closest &&
              event.target.closest(
                "[command='showchat'], [cmd='#menu showchat']",
              );
            if (!target || !WG.isPluginFeatureEnabled("chatDrawer")) return;
            if (!$('.WG_side_chat_view').length)
              WG.initSideChatPanel();
            // Only consume the native entry after the side panel handled it.
            if (!WG.toggleSideChatPanel()) return;
            event.preventDefault();
            event.stopImmediatePropagation();
          };
          document.addEventListener(
            "click",
            WG.sideChatEntryCaptureHandler,
            true,
          );
        }
        window.WGToggleSideChatPanel = WG.toggleSideChatPanel;
        window.WGOpenSideChatPanel = function () {
          if (WG.isSideChatPanelOpen()) return true;
          if (!$('.WG_side_chat_view').length) WG.initSideChatPanel();
          return WG.setSideChatPanelOpen(true);
        };
        window.WGCloseSideChatPanel = function () {
          return WG.setSideChatPanelOpen(false);
        };
        window.WGIsSideChatPanelOpen = WG.isSideChatPanelOpen;
        var rail = $(".WG_side_rail_right").first(),
          actions = rail.children(".WG_side_dashboard_actions").first(),
          view = rail.children(".WG_side_chat_view").first(),
          wasSideChatOpen = rail.hasClass("WG_side_chat_open"),
          wasSideChatInitialized = WG.sideChatPanelInitialized === true,
          sideChatViewWasCreated = false;
        if (!rail.length) return;
        if (!actions.length)
          actions = $('<div class="WG_side_dashboard_actions"></div>').prependTo(
            rail,
          );
        actions.empty().attr("aria-hidden", "false").show();
        rail.children(".WG_action_group").remove();
        if (!view.length) {
          view = $(
            '<section class="WG_side_chat_view" id="WG_side_chat_view" hidden aria-hidden="true" aria-label="聊天面板"><header class="WG_side_chat_header"><span class="WG_side_chat_title">聊天</span><button class="WG_side_chat_close" type="button" aria-label="关闭右侧聊天">关闭</button></header><div class="WG_side_chat_filters" role="toolbar" aria-label="筛选聊天记录"></div><div class="WG_side_chat_history_host"></div><div class="WG_side_chat_panel_host"></div></section>',
          ).appendTo(rail);
          sideChatViewWasCreated = true;
        }
        rail
          .off("click.WG_side_chat")
          .on("click.WG_side_chat", ".WG_side_chat_close", function () {
            WG.setSideChatPanelOpen(false);
          })
          .on("click.WG_side_chat", ".WG_side_chat_filter", function () {
            if (typeof Dialog == "undefined" || !Dialog.channel) return;
            Dialog.channel.footerChanged($(this).attr("data-channel-filter"));
            WG.renderSideChatFilters();
          });
        var shouldOpenSideChat = sideChatViewWasCreated || wasSideChatOpen;
        WG.setSideChatPanelOpen(
          shouldOpenSideChat || !wasSideChatInitialized,
        );
        WG.sideChatPanelInitialized = true;
      },
      initSideDashboard: function () {
        WG.loadEquipmentSlotCache();
        WG.applyQuickLoadoutNames();
        WG.dashboardEquipmentSignature = null;
        WG.initSideChatPanel();
        $(".WG_side_rail_right").off(
          "click.WG_side_dashboard contextmenu.WG_auto_first_round",
        );
        $(".WG_equipment_list")
          .off("click.WG_equipment_picker keydown.WG_equipment_picker")
          .on(
            "click.WG_equipment_picker keydown.WG_equipment_picker",
            ".WG_equipment_item",
            function (event) {
              if (
                event.type == "keydown" &&
                event.key != "Enter" &&
                event.key != " "
              )
                return;
              event.preventDefault();
              WG.openEquipmentPicker(
                $(this).attr("data-slot-index"),
                this,
              );
            },
          );
        $(".WG_quick_loadouts")
          .off("click.WG_quick_loadout")
          .on("click.WG_quick_loadout", ".WG_quick_loadout", function () {
            var equipmentGroup = Number($(this).attr("data-equipment-group"));
            if (equipmentGroup >= 0 && equipmentGroup < 3) {
              typeof WG.beginDashboardEquipmentBatch === "function" &&
                WG.beginDashboardEquipmentBatch();
              WG.Send("eqgroup " + equipmentGroup);
            }
          });
        $(".WG_quick_skill_loadouts")
          .off("click.WG_quick_skill")
          .on("click.WG_quick_skill", ".WG_quick_skill_loadout", function () {
            var raw = $(this).attr("data-skill-group");
            if (!/^[0-2]$/.test(raw || "")) return;
            WG.Send("skgroup " + raw);
          });
        WG.updateQuickSkillState(WG.currentSkillGroup);
        $(".WG_side_rail_left")
          .off("click.WG_preset_rename")
          .on("click.WG_preset_rename", ".WG_preset_rename", function () {
            WG.openPluginSettings();
            const input = document.getElementById("WG_plugin_loadout_name_" + this.dataset.presetKind + "_0");
            input?.focus();
            input?.select();
          });
        if (WG.equipmentPickerOutsidePointerDown) {
          document.removeEventListener("pointerdown", WG.equipmentPickerOutsidePointerDown, true);
        }
        WG.equipmentPickerOutsidePointerDown = function (event) {
          if (!$(".WG_equipment_picker").prop("hidden") &&
              !$(event.target).closest(".WG_equipment_picker_dialog").length) {
            WG.closeEquipmentPicker(false);
          }
        };
        document.addEventListener("pointerdown", WG.equipmentPickerOutsidePointerDown, true);
        $(".WG_equipment_picker")
          .off("click.WG_equipment_picker")
          .on(
            "click.WG_equipment_picker",
            ".WG_equipment_picker_close",
            WG.closeEquipmentPicker,
          )
          .on(
            "click.WG_equipment_picker",
            ".WG_equipment_picker_choice",
            function () {
              WG.equipFromPicker($(this).attr("data-item-id"));
            },
          );
        $(".WG_auto_first_round")
          .off(
            "click.WG_auto_first_round pointerdown.WG_auto_first_round_drag pointermove.WG_auto_first_round_drag pointerup.WG_auto_first_round_drag pointercancel.WG_auto_first_round_drag keydown.WG_auto_first_round_drag",
          )
          .on("click.WG_auto_first_round", function (event) {
            event.target === this && WG.closeAutoFirstRoundDialog();
          })
          .on(
            "click.WG_auto_first_round",
            ".WG_auto_first_round_close",
            WG.closeAutoFirstRoundDialog,
          )
          .on(
            "click.WG_auto_first_round",
            "[data-first-round-command]",
            function () {
              WG.changeAutoFirstRoundDraft(
                $(this).attr("data-first-round-command"),
                $(this).attr("data-skill-id"),
              );
            },
          )
          .on(
            "click.WG_auto_first_round",
            ".WG_auto_first_round_clear",
            function () {
              WG.autoFirstRoundDraft = [];
              WG.renderAutoFirstRoundDialog();
            },
          )
          .on(
            "click.WG_auto_first_round",
            ".WG_auto_first_round_save",
            function () {
              WG.saveAutoFirstRoundConfig(WG.autoFirstRoundDraft || []);
              messageAppend("<hio>自动攻击</hio>首轮出招顺序已保存");
              WG.closeAutoFirstRoundDialog();
            },
          )
          .on(
            "pointerdown.WG_auto_first_round_drag",
            ".WG_auto_first_round_row",
            WG.beginAutoFirstRoundDrag,
          )
          .on(
            "pointermove.WG_auto_first_round_drag",
            ".WG_auto_first_round_row",
            WG.moveAutoFirstRoundDrag,
          )
          .on(
            "pointerup.WG_auto_first_round_drag pointercancel.WG_auto_first_round_drag",
            ".WG_auto_first_round_row",
            WG.endAutoFirstRoundDrag,
          )
          .on(
            "keydown.WG_auto_first_round_drag",
            ".WG_auto_first_round_drag_handle",
            WG.keyAutoFirstRoundDrag,
          );
        $(document)
          .off("keydown.WG_equipment_picker keydown.WG_auto_first_round")
          .on("keydown.WG_equipment_picker", function (event) {
            if (
              event.key == "Escape" &&
              !$(".WG_equipment_picker").prop("hidden") &&
              (typeof IsTopWGPopupLayer != "function" ||
                IsTopWGPopupLayer($(".WG_equipment_picker")))
            ) {
              WG.closeEquipmentPicker();
              event.preventDefault();
              event.stopImmediatePropagation();
            }
          })
          .on("keydown.WG_auto_first_round", function (event) {
            if (
              event.key == "Escape" &&
              !$(".WG_auto_first_round").prop("hidden") &&
              (typeof IsTopWGPopupLayer != "function" ||
                IsTopWGPopupLayer($(".WG_auto_first_round")))
            ) {
              WG.closeAutoFirstRoundDialog();
              event.preventDefault();
              event.stopImmediatePropagation();
            }
          });
        $(window)
          .off("resize.WG_equipment_picker_position")
          .on(
            "resize.WG_equipment_picker_position",
            WG.scheduleEquipmentPickerPosition,
          );
        if (WG.equipmentPickerHook == null)
          WG.equipmentPickerHook = WG.add_hook(
            ["dialog", "actions"],
            WG.handleEquipmentPickerEvent,
          );
        WG.updateSideDashboard();
      },
      sideRailSizeKey: "WG_side_rail_widths",
      applySideRailWidths: function (leftWidth, rightWidth, persist) {
        leftWidth = Math.max(8, Math.min(30, Number(leftWidth) || 15));
        rightWidth = Math.max(8, Math.min(30, Number(rightWidth) || 15));
        WG.sideRailWidths = { left: leftWidth, right: rightWidth };
        document.documentElement.style.setProperty(
          "--WG-left-rail-width",
          leftWidth + "vw",
        );
        document.documentElement.style.setProperty(
          "--WG-right-rail-width",
          rightWidth + "vw",
        );
        !$(".WG_equipment_picker").prop("hidden") &&
          WG.scheduleEquipmentPickerPosition();
        persist &&
          window.localStorage.setItem(
            WG.sideRailSizeKey,
            JSON.stringify(WG.sideRailWidths),
          );
      },
      restoreSideRailWidths: function () {
        var savedWidths = window.localStorage.getItem(WG.sideRailSizeKey);
        if (savedWidths) {
          try {
            savedWidths = JSON.parse(savedWidths);
            if (
              Number.isFinite(Number(savedWidths.left)) &&
              Number.isFinite(Number(savedWidths.right))
            ) {
              WG.applySideRailWidths(
                savedWidths.left,
                savedWidths.right,
                false,
              );
              return;
            }
          } catch (error) {
            window.localStorage.removeItem(WG.sideRailSizeKey);
          }
        }
        WG.applySideRailWidths(15, 15, false);
      },
      initSideRailResizers: function () {
        var handles = $(".WG_rail_resizer"),
          dragState = null;
        if (!handles.length) return;
        WG.restoreSideRailWidths();
        handles
          .off(".WG_rail_resize")
          .on("pointerdown.WG_rail_resize", function (event) {
            var pointerEvent = event.originalEvent;
            if (pointerEvent.button != null && pointerEvent.button !== 0) return;
            dragState = {
              side: $(this).attr("data-side"),
              pointerId: pointerEvent.pointerId,
              handle: this,
            };
            $(this).addClass("WG_dragging");
            $(document.body).addClass("WG_resizing_rails");
            this.setPointerCapture && this.setPointerCapture(pointerEvent.pointerId);
            event.preventDefault();
          })
          .on("pointermove.WG_rail_resize", function (event) {
            var pointerEvent = event.originalEvent;
            if (!dragState || pointerEvent.pointerId !== dragState.pointerId) return;
            var leftWidth = WG.sideRailWidths.left,
              rightWidth = WG.sideRailWidths.right;
            dragState.side == "left"
              ? (leftWidth = (pointerEvent.clientX * 100) / window.innerWidth)
              : (rightWidth =
                  ((window.innerWidth - pointerEvent.clientX) * 100) /
                  window.innerWidth);
            WG.applySideRailWidths(leftWidth, rightWidth, false);
            event.preventDefault();
          })
          .on(
            "pointerup.WG_rail_resize pointercancel.WG_rail_resize",
            function (event) {
              var pointerEvent = event.originalEvent;
              if (!dragState || pointerEvent.pointerId !== dragState.pointerId)
                return;
              $(dragState.handle).removeClass("WG_dragging");
              $(document.body).removeClass("WG_resizing_rails");
              WG.applySideRailWidths(
                WG.sideRailWidths.left,
                WG.sideRailWidths.right,
                true,
              );
              dragState = null;
            },
          )
          .on("dblclick.WG_rail_resize", function () {
            WG.applySideRailWidths(15, 15, true);
          })
          .on("keydown.WG_rail_resize", function (event) {
            if (event.key != "ArrowLeft" && event.key != "ArrowRight") return;
            var direction = event.key == "ArrowRight" ? 1 : -1,
              leftWidth = WG.sideRailWidths.left,
              rightWidth = WG.sideRailWidths.right;
            $(this).attr("data-side") == "left"
              ? (leftWidth += direction)
              : (rightWidth -= direction);
            WG.applySideRailWidths(leftWidth, rightWidth, true);
            event.preventDefault();
          });
      },
      ensureNativeControlsVisible: function () {
        $(".bottom-bar > .tool-item")
          .not(".state-tool")
          .css({ visibility: "visible", opacity: 1 });
        if (typeof ToolAction !== "undefined") {
          ToolAction.InitTools();
          if (!ToolAction.HasUserToggled) ToolAction.SetToolsOpen(false);
        } else if (!$(".right-bar").hasClass("WG_horizontal_menu_open") &&
                   $(".bottom-bar > .br-tool").hasClass("hide-tool")) {
          $(".right-bar > .tool-item").css({ display: "none", opacity: 0 });
          $(".right-bar").removeClass("WG_horizontal_menu_open");
          $(".bottom-bar > .br-tool")
            .addClass("hide-tool")
            .attr("aria-expanded", "false")
            .attr("title", "展开菜单");
        }
      },
      setFloatingPanelOpen: function (isOpen) {
        window.localStorage.setItem("closeBorad", String(!isOpen));
        $(".WG_floating_panel").css("display", isOpen ? "flex" : "none");
        $(".WG_floating_toggle")
          .attr("aria-expanded", String(isOpen))
          .text("脚本");
        isOpen && WG.positionFloatingPanel();
      },
      showhideborad: function (event) {
        if (WG.suppressFloatingToggleClick) {
          event && event.preventDefault();
          return;
        }
        WG.setFloatingPanelOpen(event ? true : !$(".WG_floating_panel").is(":visible"));
      },
      floatingTogglePositionKey: "WG_floating_toggle_position",
      floatingToggleLockedKey: "WG_floating_toggle_locked",
      floatingPanelPositionKey: "WG_floating_panel_position",
      floatingPanelSizeKey: "WG_floating_panel_size",
      setFloatingToggleLocked: function (locked) {
        WG.floatingToggleLocked = Boolean(locked);
        window.localStorage.setItem(WG.floatingToggleLockedKey, String(WG.floatingToggleLocked));
        $(".WG_floating_toggle")
          .toggleClass("WG_position_locked", WG.floatingToggleLocked)
          .attr("title", WG.floatingToggleLocked
            ? "脚本（位置已固定，右键解锁）"
            : "脚本（拖动移动，右键固定位置）");
      },
      clampFloatingTogglePosition: function (left, top, button) {
        var margin = 8,
          width = button.outerWidth() || 0,
          height = button.outerHeight() || 0;
        return {
          left: Math.max(
            margin,
            Math.min(left, window.innerWidth - width - margin),
          ),
          top: Math.max(
            margin,
            Math.min(top, window.innerHeight - height - margin),
          ),
        };
      },
      applyFloatingTogglePosition: function (left, top, persist) {
        var button = $(".WG_floating_toggle");
        if (!button.length) return;
        var position = WG.clampFloatingTogglePosition(left, top, button);
        const inputRow = document.querySelector(".WG_side_chat_view:not([hidden]) .WG_side_chat_input_row");
        const row = inputRow?.getBoundingClientRect();
        const width = button.outerWidth();
        const height = button.outerHeight();
        if (row?.height && position.left < row.right && position.left + width > row.left &&
            position.top < row.bottom && position.top + height > row.top) {
          position.left = Math.max(8, row.left - width - 8);
        }
        button.css({
          left: position.left + "px",
          top: position.top + "px",
          right: "auto",
          bottom: "auto",
        });
        persist &&
          window.localStorage.setItem(
            WG.floatingTogglePositionKey,
            JSON.stringify(position),
          );
      },
      restoreFloatingTogglePosition: function () {
        var savedPosition = window.localStorage.getItem(
          WG.floatingTogglePositionKey,
        );
        if (!savedPosition) return;
        try {
          savedPosition = JSON.parse(savedPosition);
          Number.isFinite(savedPosition.left) &&
            Number.isFinite(savedPosition.top) &&
            WG.applyFloatingTogglePosition(
              savedPosition.left,
              savedPosition.top,
              false,
            );
        } catch (error) {
          window.localStorage.removeItem(WG.floatingTogglePositionKey);
        }
      },
      positionFloatingPanel: function () {
        var panel = $(".WG_floating_panel");
        if (!panel.is(":visible")) return;
        if (!WG.floatingPanelPosition) {
          try {
            var saved = JSON.parse(window.localStorage.getItem(WG.floatingPanelPositionKey));
            if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
              WG.floatingPanelPosition = saved;
            }
          } catch (error) {
            window.localStorage.removeItem(WG.floatingPanelPositionKey);
          }
        }
        var position = WG.floatingPanelPosition || {
          left: (window.innerWidth - panel.outerWidth()) / 2,
          top: (window.innerHeight - panel.outerHeight()) / 2,
        };
        WG.applyFloatingPanelPosition(position.left, position.top, false);
      },
      applyFloatingPanelPosition: function (left, top, persist) {
        var panel = $(".WG_floating_panel");
        if (!panel.length) return;
        var position = WG.clampFloatingTogglePosition(left, top, panel);
        WG.floatingPanelPosition = position;
        panel.css({
          left: position.left + "px",
          top: position.top + "px",
          right: "auto",
          bottom: "auto",
        });
        persist && window.localStorage.setItem(
          WG.floatingPanelPositionKey, JSON.stringify(position),
        );
      },
      initFloatingPanelDrag: function () {
        var header = $(".WG_floating_header"), dragState = null;
        var panel = $(".WG_floating_panel");
        try {
          var savedSize = JSON.parse(window.localStorage.getItem(WG.floatingPanelSizeKey));
          if (savedSize && Number.isFinite(savedSize.width) && Number.isFinite(savedSize.height)) {
            panel.css({ width: savedSize.width + "px", height: savedSize.height + "px" });
          }
        } catch (error) {
          window.localStorage.removeItem(WG.floatingPanelSizeKey);
        }
        WG.floatingPanelResizeObserver && WG.floatingPanelResizeObserver.disconnect();
        if (panel.length && typeof ResizeObserver !== "undefined") {
          WG.floatingPanelResizeObserver = new ResizeObserver(function () {
            if (!panel.is(":visible")) return;
            // Native resize writes inline dimensions; automatic content growth does not.
            if (panel[0].style.width && panel[0].style.height) {
              window.localStorage.setItem(WG.floatingPanelSizeKey, JSON.stringify({
                width: panel.outerWidth(), height: panel.outerHeight(),
              }));
            }
            WG.positionFloatingPanel();
          });
          WG.floatingPanelResizeObserver.observe(panel[0]);
        }
        header.off(".WG_floating_panel_drag")
          .on("pointerdown.WG_floating_panel_drag", function (event) {
            var pointerEvent = event.originalEvent;
            if (pointerEvent.button !== 0 || $(event.target).closest("button").length) return;
            var rect = $(".WG_floating_panel")[0].getBoundingClientRect();
            dragState = { pointerId: pointerEvent.pointerId, startX: pointerEvent.clientX,
              startY: pointerEvent.clientY, left: rect.left, top: rect.top };
            this.setPointerCapture && this.setPointerCapture(pointerEvent.pointerId);
            header.addClass("WG_dragging");
            event.preventDefault();
          })
          .on("pointermove.WG_floating_panel_drag", function (event) {
            var pointerEvent = event.originalEvent;
            if (!dragState || pointerEvent.pointerId !== dragState.pointerId) return;
            WG.applyFloatingPanelPosition(
              dragState.left + pointerEvent.clientX - dragState.startX,
              dragState.top + pointerEvent.clientY - dragState.startY, false,
            );
            event.preventDefault();
          })
          .on("pointerup.WG_floating_panel_drag pointercancel.WG_floating_panel_drag", function (event) {
            if (!dragState || event.originalEvent.pointerId !== dragState.pointerId) return;
            header.removeClass("WG_dragging");
            var rect = $(".WG_floating_panel")[0].getBoundingClientRect();
            WG.applyFloatingPanelPosition(rect.left, rect.top, true);
            dragState = null;
          });
      },
      initFloatingToggleDrag: function () {
        var button = $(".WG_floating_toggle"),
          dragState = null;
        if (!button.length) return;
        WG.restoreFloatingTogglePosition();
        WG.setFloatingToggleLocked(window.localStorage.getItem(WG.floatingToggleLockedKey) === "true");
        WG.initFloatingPanelDrag();
        button
          .off(".WG_floating_drag")
          .on("contextmenu.WG_floating_drag", function (event) {
            event.preventDefault();
            event.stopPropagation();
            WG.setFloatingToggleLocked(!WG.floatingToggleLocked);
          })
          .on("pointerdown.WG_floating_drag", function (event) {
            var pointerEvent = event.originalEvent;
            if (WG.floatingToggleLocked) return;
            if (pointerEvent.button != null && pointerEvent.button !== 0) return;
            var rect = this.getBoundingClientRect();
            dragState = {
              pointerId: pointerEvent.pointerId,
              startX: pointerEvent.clientX,
              startY: pointerEvent.clientY,
              startLeft: rect.left,
              startTop: rect.top,
              dragged: false,
            };
            this.setPointerCapture && this.setPointerCapture(pointerEvent.pointerId);
          })
          .on("pointermove.WG_floating_drag", function (event) {
            var pointerEvent = event.originalEvent;
            if (!dragState || pointerEvent.pointerId !== dragState.pointerId) return;
            var deltaX = pointerEvent.clientX - dragState.startX,
              deltaY = pointerEvent.clientY - dragState.startY;
            if (!dragState.dragged && Math.hypot(deltaX, deltaY) < 5) return;
            dragState.dragged = true;
            button.addClass("WG_dragging");
            event.preventDefault();
            WG.applyFloatingTogglePosition(
              dragState.startLeft + deltaX,
              dragState.startTop + deltaY,
              false,
            );
          })
          .on(
            "pointerup.WG_floating_drag pointercancel.WG_floating_drag",
            function (event) {
              var pointerEvent = event.originalEvent;
              if (!dragState || pointerEvent.pointerId !== dragState.pointerId)
                return;
              button.removeClass("WG_dragging");
              if (dragState.dragged) {
                var rect = this.getBoundingClientRect();
                WG.applyFloatingTogglePosition(rect.left, rect.top, true);
                WG.suppressFloatingToggleClick = true;
                setTimeout(() => {
                  WG.suppressFloatingToggleClick = false;
                }, 0);
              }
              dragState = null;
            },
          );
        $(window)
          .off("resize.WG_floating_drag")
          .on("resize.WG_floating_drag", function () {
            var rect = button[0].getBoundingClientRect();
            WG.applyFloatingTogglePosition(rect.left, rect.top, true);
            WG.positionFloatingPanel();
          });
      },
    });
  });
})(window);

